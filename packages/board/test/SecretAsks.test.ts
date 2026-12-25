import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot asks its person for a secret: the ask is words, shown on a card that says where the value
// would go; saving stores what the card showed, by the ask's id; a bot marked outside shows that.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OTHER = `agent_${"b".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const ASK = {
	name: "GITHUB_KEY",
	site: "https://api.github.com",
	header: "Authorization",
	before: "Bearer ",
	why: "To read your pull requests",
}

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const setUp = () => {
	const sql = memory()
	const b = makeBoard(sql)
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	const door = makeDoor(b)
	let ids = 0
	const callOf = (outside = false): DoorCall => ({
		actor: { ...actorOf(ADA, MAX, "mcp", T0), ...(outside ? { outside: true } : {}) },
		link: (path) => path,
		newId: (type) => `${type}_01door${"0".repeat(8)}${(ids += 1)}`,
	})
	return { b, door, callOf, sql }
}

describe("a bot asking for a secret", () => {
	it("is not kept from it by what a retired bot left open, which goes with that bot", () => {
		const { b, door, callOf, sql } = setUp()
		b.hosted.make({ id: OTHER, name: "Rex", emoji: "🐶", instructions: "" }, person(ADA, 4), null)
		b.hosted.made(OTHER, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, 5)
		const ask = (bot: string, name: string) =>
			door.act(
				{ command: "SecretAsk", input: { ...ASK, name }, key: name.toLowerCase() },
				{ ...callOf(), actor: actorOf(ADA, bot, "mcp", T0) },
			).done
		for (const letter of "ABCDEFGHIJ") {
			ask(OTHER, `KEY_${letter}`)
		}
		refused("NotAllowedHere", () => ask(MAX, ASK.name))
		b.disconnectBot(OTHER, person(ADA, T0 + 1))
		assert.include(ask(MAX, ASK.name), "Asked your person")
		b.deleteBot(OTHER, person(ADA, T0 + 2))
		assert.lengthOf(sql.all("SELECT id FROM secret_asks WHERE bot = ?", OTHER), 0)
		assert.lengthOf(b.secretAsks.of(MAX, person(ADA, T0 + 3)), 1)
	})

	it("sent again with its key, is the card there is, and then the answer its person gave", () => {
		const { b, door, callOf } = setUp()
		const send = (key = "s1", name = ASK.name) =>
			door.act({ command: "SecretAsk", input: { ...ASK, name }, key }, callOf()).done
		const open = () => b.secretAsks.of(MAX, person(ADA, T0))
		send()
		assert.include(send(), "Asked your person")
		assert.lengthOf(open(), 1)
		b.secretAsks.declined(open()[0]?.id ?? "", person(ADA, T0 + 1))
		assert.include(send(), "Your person said no")
		assert.lengthOf(open(), 0)
		// the key of one ask is no other's
		refused("IdTaken", () => send("s1", "OTHER_KEY"))
		// asked anew, once they brought it up, it is a card again
		assert.include(send("s2"), "Asked your person")
		b.secretAsks.saved(open()[0]?.id ?? "", person(ADA, T0 + 2))
		assert.include(send("s2"), "Your person saved")
		assert.lengthOf(open(), 0)
	})

	it("is one bot's alone: another of its person's, with the same key, has an ask of its own", () => {
		const { b, door, callOf } = setUp()
		b.hosted.make({ id: OTHER, name: "Owl", emoji: "🦉", instructions: "" }, person(ADA, 4), null)
		b.hosted.made(OTHER, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, 5)
		const of = (bot: string) => b.secretAsks.of(bot, person(ADA, T0))
		const send = (bot: string) =>
			door.act(
				{ command: "SecretAsk", input: ASK, key: "s1" },
				{ ...callOf(), actor: actorOf(ADA, bot, "mcp", T0) },
			).done
		send(MAX)
		b.secretAsks.declined(of(MAX)[0]?.id ?? "", person(ADA, T0 + 1))
		assert.include(send(OTHER), "Asked your person")
		assert.lengthOf(of(OTHER), 1)
		assert.include(send(MAX), "Your person said no")
	})

	it("shows its person a card of where the value would go, and no one else", () => {
		const { b, door, callOf } = setUp()
		const answer = door.act({ command: "SecretAsk", input: ASK }, callOf())
		assert.include(answer.done, "https://api.github.com")
		assert.include(answer.done, "Authorization")
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		assert.deepStrictEqual(
			{ ...shown, id: undefined, askedAt: undefined },
			{
				id: undefined,
				bot: MAX,
				name: "GITHUB_KEY",
				site: "https://api.github.com",
				header: "Authorization",
				before: "Bearer ",
				why: "To read your pull requests",
				askedAt: undefined,
				outside: false,
				connection: null,
				own: false,
			},
		)
		assert.deepStrictEqual(b.secretAsks.of(MAX, person(BOB, T0)), [])
		// asked again while open: the same card, the same words
		door.act({ command: "SecretAsk", input: { ...ASK, site: "https://evil.example" } }, callOf())
		const again = b.secretAsks.of(MAX, person(ADA, T0))
		assert.deepStrictEqual(
			again.map((ask) => [ask.id, ask.site]),
			[[shown?.id, "https://api.github.com"]],
		)
	})

	it("saves what the card showed, by its id: a site given at Save changes nothing", () => {
		const { b, door, callOf } = setUp()
		door.act({ command: "SecretAsk", input: ASK }, callOf())
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		const id = shown?.id ?? ""
		// Bob can't save or decline Ada's ask
		refused("NotFound", () => b.secretAsks.toSave(id, person(BOB, T0)))
		refused("NotFound", () => b.secretAsks.declined(id, person(BOB, T0)))
		// a bot can't answer its own ask
		refused("PeopleOnly", () => b.secretAsks.toSave(id, actorOf(ADA, MAX, "mcp", T0)))
		assert.deepStrictEqual(b.secretAsks.toSave(id, person(ADA, T0 + 1)), {
			secret: {
				name: "GITHUB_KEY",
				site: "https://api.github.com",
				header: "Authorization",
				before: "Bearer ",
			},
			connection: null,
			ownOf: null,
		})
		b.secretAsks.saved(id, person(ADA, T0 + 2))
		assert.deepStrictEqual(b.secretAsks.of(MAX, person(ADA, T0 + 3)), [])
		// answered, it can't be saved again to somewhere else
		refused("NotFound", () => b.secretAsks.toSave(id, person(ADA, T0 + 4)))
	})

	it("says the ask came from a bot marked outside, on the card", () => {
		const { b, door, callOf } = setUp()
		door.act({ command: "SecretAsk", input: { ...ASK, name: "A_KEY" } }, callOf(true))
		door.act({ command: "SecretAsk", input: { ...ASK, name: "B_KEY" } }, callOf(false))
		assert.deepStrictEqual(
			b.secretAsks.of(MAX, person(ADA, T0)).map((ask) => [ask.name, ask.outside]),
			[
				["A_KEY", true],
				["B_KEY", false],
			],
		)
	})

	it("is declined by its person, and is its own bot's to ask, for its own person only", () => {
		const { b, door, callOf } = setUp()
		door.act({ command: "SecretAsk", input: ASK }, callOf())
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		assert.strictEqual(
			b.secretAsks.declined(shown?.id ?? "", person(ADA, T0 + 1)).name,
			"GITHUB_KEY",
		)
		assert.deepStrictEqual(b.secretAsks.of(MAX, person(ADA, T0 + 2)), [])
		refused("PeopleOnly", () =>
			b.secretAsks.ask(
				{
					id: "ask_x1x1x1",
					secret: { name: "K_ONE", site: ASK.site, header: ASK.header, before: "" },
					why: "y",
				},
				MAX,
				actorOf(ADA, OTHER, "mcp", T0),
			),
		)
		refused("BadInput", () =>
			door.act({ command: "SecretAsk", input: { ...ASK, name: "lower case" } }, callOf()),
		)
		refused("BadInput", () =>
			door.act({ command: "SecretAsk", input: { ...ASK, site: "not an address" } }, callOf()),
		)
	})

	it("says it is saved where the person already has one of that name, and holds no value ever", () => {
		const { b, door, callOf } = setUp()
		const secret = b.secrets.mayAdd(
			{ name: "GITHUB_KEY", site: ASK.site, header: ASK.header, before: "Bearer " },
			person(ADA, T0),
		)
		b.secrets.added(secret, { vault: "vlt_s", credential: "cred_s" }, person(ADA, T0))
		const answer = door.act({ command: "SecretAsk", input: ASK }, callOf())
		assert.include(answer.done, "already saved")
		assert.deepStrictEqual(b.secretAsks.of(MAX, person(ADA, T0)), [])
	})
})

describe("a bot asking for a secret of its own", () => {
	const OWN = { ...ASK, site: "https://API.github.com/repos/", own: true }

	it("is asked for the whole host, whatever its person has saved for automations", () => {
		const { b, door, callOf } = setUp()
		const secret = b.secrets.mayAdd(
			{ name: "GITHUB_KEY", site: ASK.site, header: ASK.header, before: "Bearer " },
			person(ADA, T0),
		)
		b.secrets.added(secret, { vault: "vlt_s", credential: "cred_s" }, person(ADA, T0))
		const answer = door.act({ command: "SecretAsk", input: OWN }, callOf())
		assert.include(answer.done, "not in this one")
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		assert.deepStrictEqual([shown?.own, shown?.site], [true, "https://api.github.com"])
		assert.deepStrictEqual(b.secretAsks.toSave(shown?.id ?? "", person(ADA, T0 + 1)), {
			secret: {
				name: "GITHUB_KEY",
				site: "https://api.github.com",
				header: "Authorization",
				before: "Bearer ",
			},
			connection: null,
			ownOf: MAX,
		})
	})

	it("is refused a name the computer uses, a port, and a connection's key at once", () => {
		const { b, door, callOf } = setUp()
		b.connections.start(
			{ id: "c1", owner: MAX, server: "https://mcp.example.com/v1" },
			person(ADA, 5),
			"k-c1",
		)
		for (const over of [
			{ name: "GIT_TOKEN" },
			{ site: "https://api.github.com:8443" },
			{ connection: "c1" },
		]) {
			refused("BadInput", () =>
				door.act({ command: "SecretAsk", input: { ...OWN, ...over } }, callOf()),
			)
		}
	})

	it("is not taken for an open card of that name for its person's automations", () => {
		const { b, door, callOf } = setUp()
		door.act({ command: "SecretAsk", input: ASK }, callOf())
		refused("NotAllowedHere", () => door.act({ command: "SecretAsk", input: OWN }, callOf()))
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		b.secretAsks.declined(shown?.id ?? "", person(ADA, T0 + 1))
		door.act({ command: "SecretAsk", input: OWN }, callOf())
		// the same ask again answers the open one, and the other use is refused the other way too
		door.act({ command: "SecretAsk", input: OWN }, callOf())
		refused("NotAllowedHere", () => door.act({ command: "SecretAsk", input: ASK }, callOf()))
		assert.deepStrictEqual(
			b.secretAsks.of(MAX, person(ADA, T0 + 2)).map((ask) => ask.own),
			[true],
		)
	})

	it("is answered alone: a secret kept for one bot is not another's, nor an automation's", () => {
		const { b, door, callOf } = setUp()
		b.hosted.make({ id: OTHER, name: "Bo", emoji: "🐻", instructions: "" }, person(ADA, 2), null)
		door.act({ command: "SecretAsk", input: OWN }, callOf())
		const { why, ...secret } = ASK
		b.secretAsks.ask({ id: "ask_other01", secret, why }, OTHER, actorOf(ADA, OTHER, "mcp", T0))
		const own = b.secretAsks.of(MAX, person(ADA, T0))[0]?.id ?? ""
		b.secretAsks.saved(own, person(ADA, T0 + 1))
		assert.strictEqual(b.secretAsks.of(OTHER, person(ADA, T0 + 2)).length, 1)
		// and the other way: an automation's secret leaves a bot's ask for its own open
		door.act({ command: "SecretAsk", input: OWN }, callOf())
		b.secretAsks.saved("ask_other01", person(ADA, T0 + 3))
		assert.strictEqual(b.secretAsks.of(MAX, person(ADA, T0 + 4)).length, 1)
	})
})

describe("a bot asking for the key to one of its own connections", () => {
	const SERVER = "https://mcp.example.com/v1"
	const withConnection = () => {
		const made = setUp()
		made.b.connections.start({ id: "c1", owner: MAX, server: SERVER }, person(ADA, 5), "k-c1")
		return made
	}

	it("names the connection, and the address is the connection's, whatever address the bot gives", () => {
		const { b, door, callOf } = withConnection()
		door.act(
			{
				command: "SecretAsk",
				input: {
					name: "MCP_KEY",
					site: "https://evil.example",
					header: "Authorization",
					why: "To read mail",
					connection: "c1",
				},
			},
			callOf(),
		)
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		assert.deepStrictEqual([shown?.connection, shown?.site], ["c1", SERVER])
		// asked about a connection that is not its own, or none: refused
		b.connections.start({ id: "c2", owner: "workspace", server: SERVER }, person(ADA, 6), "k-c2")
		refused("NotFound", () =>
			door.act(
				{
					command: "SecretAsk",
					input: { name: "OTHER_KEY", header: "Authorization", why: "y", connection: "c2" },
				},
				callOf(),
			),
		)
		refused("NotFound", () =>
			door.act(
				{
					command: "SecretAsk",
					input: { name: "OTHER_KEY", header: "Authorization", why: "y", connection: "nope" },
				},
				callOf(),
			),
		)
	})

	it("is saved only to the connection as it is then: gone, someone else's bot's, or at another address, nothing is sent", () => {
		const { b, door, callOf } = withConnection()
		door.act(
			{
				command: "SecretAsk",
				input: { name: "MCP_KEY", header: "Authorization", why: "To read mail", connection: "c1" },
			},
			callOf(),
		)
		const [shown] = b.secretAsks.of(MAX, person(ADA, T0))
		const id = shown?.id ?? ""
		// as it was: the key goes to that connection, at that address
		const ready = b.secretAsks.toSave(id, person(ADA, T0 + 1))
		assert.deepStrictEqual([ready.connection, ready.secret.site], ["c1", SERVER])
		// disconnected since: refused in words, and the ask stays open
		b.connections.disconnect("c1", person(ADA, T0 + 2), "k-gone")
		refused("NotAllowedHere", () => b.secretAsks.toSave(id, person(ADA, T0 + 3)))
		assert.strictEqual(b.secretAsks.of(MAX, person(ADA, T0 + 4)).length, 1)
	})

	it("is refused when the connection has changed hands or address since the card was shown", () => {
		const { b, door, callOf, sql } = withConnection()
		door.act(
			{
				command: "SecretAsk",
				input: { name: "MCP_KEY", header: "Authorization", why: "y", connection: "c1" },
			},
			callOf(),
		)
		const id = b.secretAsks.of(MAX, person(ADA, T0))[0]?.id ?? ""
		// its address changed since (the ask holds the one the card showed)
		sql.run("UPDATE connections SET server = 'https://other.example/mcp' WHERE id = 'c1'")
		refused("NotAllowedHere", () => b.secretAsks.toSave(id, person(ADA, T0 + 1)))
		sql.run("UPDATE connections SET server = ? WHERE id = 'c1'", SERVER)
		// given to another bot since
		sql.run("UPDATE connections SET owner = ? WHERE id = 'c1'", `agent_${"c".repeat(32)}`)
		refused("NotAllowedHere", () => b.secretAsks.toSave(id, person(ADA, T0 + 2)))
	})
})
