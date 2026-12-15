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
	const b = makeBoard(memory())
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
	return { b, door, callOf }
}

describe("a bot asking for a secret", () => {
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
			name: "GITHUB_KEY",
			site: "https://api.github.com",
			header: "Authorization",
			before: "Bearer ",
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
