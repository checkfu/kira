import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import type { CatalogDetail } from "../src/Catalog.ts"
import { OFFERS_OPEN } from "../src/ConnectionOffers.ts"
import { WORKSPACE } from "../src/Connections.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot offers its person an app to connect: the offer is a card and no connection; its person
// connects it, and the bot takes that connection; a no is not asked past in the same conversation.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const T0 = Date.UTC(2026, 11, 24, 8, 0)
const NOTES: CatalogDetail = {
	id: "notes",
	name: "Notes App",
	domain: "notes.example",
	categories: [],
	how: "key",
	url: "https://notes.example/mcp",
	settings: [],
	header: null,
	permissions: null,
}
const WHY = "To read the notes you asked about"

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
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	const door = makeDoor(board, true)
	let ids = 0
	const offer = (input: Readonly<Record<string, string>>, by: Partial<DoorCall["actor"]> = {}) =>
		door.act(
			{ command: "ConnectionOffer", input: { why: WHY, ...input }, key: `offer-${(ids += 1)}` },
			{
				actor: { ...actorOf(ADA, MAX, "mcp", T0), ...by },
				link: (path) => path,
				newId: (type) => `${type}_01door${(ids += 1)}`,
				apps: new Map([
					["notes", NOTES],
					["odd", { ...NOTES, id: "odd", how: "other" }],
				]),
			},
		)
	const shown = (who = ADA) => board.connectionOffers.of(MAX, person(who, T0))
	/** Ada connects it from the card, as ConnectionStart does with an offer. */
	const begin = (offered: string, id = "c1") =>
		board.atomically(() => {
			const made = board.connections.start(
				{ id, owner: WORKSPACE, server: NOTES.url, kind: "api", catalogId: "notes" },
				person(ADA, T0 + 1),
				`start-${id}`,
			)
			board.connectionOffers.begun(offered, made, person(ADA, T0 + 1), `start-${id}`)
		})
	return { board, offer, shown, begin }
}

describe("a bot offering to use an app", () => {
	it("makes a card for its person and no connection, with the app named as the service names it", () => {
		const { board, offer, shown } = setUp()
		assert.include(offer({ app: "notes" }).done, "Notes App")
		assert.deepStrictEqual(
			shown().map(({ id: _id, ...card }) => card),
			[
				{
					bot: MAX,
					app: "notes",
					name: "Notes App",
					address: "notes.example",
					why: WHY,
					at: T0,
					outside: false,
					connection: null,
					have: null,
				},
			],
		)
		assert.deepStrictEqual(shown(BOB), [])
		assert.deepStrictEqual(board.connections.list(), [])
		// offered again while it waits, it is the card there is
		offer({ app: "notes" })
		assert.strictEqual(shown().length, 1)
	})

	it("gives the bot the connection its person begins, and is done once its tools are confirmed", () => {
		const { board, offer, shown, begin } = setUp()
		offer({ app: "notes" })
		const id = shown()[0]?.id ?? ""
		refused("NotFound", () => board.connectionOffers.declined(id, person(BOB, T0)))
		begin(id)
		assert.deepStrictEqual(board.connections.get("c1")?.attached, [MAX])
		assert.strictEqual(shown()[0]?.connection, "c1")
		// the answer lost and sent again changes nothing
		begin(id)
		assert.strictEqual(board.connections.list().length, 1)
		board.connections.listed("c1", [{ name: "search", description: "Finds", readOnly: true }], T0)
		const was = board.connections.get("c1")?.foundDigest ?? ""
		board.connections.confirm("c1", was, ["search"], person(ADA, T0 + 2), "confirm")
		board.connectionOffers.confirmed("c1", T0 + 2)
		assert.deepStrictEqual(shown(), [])
		// it has the app now, so there is nothing to offer
		assert.include(offer({ app: "notes" }).done, "already")
		assert.deepStrictEqual(shown(), [])
	})

	it("starts no connection for an offer that was answered, and shows one its person let go as not begun", () => {
		const { board, offer, shown, begin } = setUp()
		offer({ app: "notes" })
		const id = shown()[0]?.id ?? ""
		begin(id)
		board.connections.disconnect("c1", person(ADA, T0 + 2), "gone")
		assert.strictEqual(shown()[0]?.connection, null)
		board.connectionOffers.declined(id, person(ADA, T0 + 3))
		refused("Changed", () => begin(id, "c2"))
		assert.isUndefined(board.connections.get("c2"))
	})

	it("offers the workspace's own where it has one its person may give, and takes that", () => {
		const { board, offer, shown } = setUp()
		// Bob's own account is Bob's alone: it is not Ada's to give
		board.people.setRole(BOB, "admin", person(ADA, 4))
		board.connections.start(
			{ id: "bobs", owner: WORKSPACE, server: NOTES.url, catalogId: "notes", ownAccount: BOB },
			person(BOB, 5),
			"k-bobs",
		)
		offer({ app: "notes" })
		assert.strictEqual(shown()[0]?.have, null)
		board.connections.start(
			{ id: "team", owner: WORKSPACE, server: NOTES.url, catalogId: "notes" },
			person(ADA, 6),
			"k-team",
		)
		const [card] = shown()
		assert.strictEqual(card?.have, "team")
		const id = card?.id ?? ""
		refused("PeopleOnly", () =>
			board.connectionOffers.take(id, actorOf(ADA, MAX, "mcp", T0), "take"),
		)
		assert.strictEqual(board.connectionOffers.take(id, person(ADA, T0 + 1), "take").id, "team")
		assert.strictEqual(board.connectionOffers.take(id, person(ADA, T0 + 1), "take").id, "team")
		assert.deepStrictEqual(board.connections.get("team")?.attached, [MAX])
	})

	it("is not made again in a conversation its person said no in", () => {
		const { board, offer, shown } = setUp()
		board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 4))
		board.hosted.attach("chat_00000001", "run_1", 5)
		offer({ app: "notes" })
		board.connectionOffers.declined(shown()[0]?.id ?? "", person(ADA, T0 + 1))
		assert.deepStrictEqual(shown(), [])
		refused("Changed", () => offer({ app: "notes" }))
		board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(ADA, T0 + 2))
		board.hosted.attach("chat_00000002", "run_2", T0 + 3)
		offer({ app: "notes" })
		assert.strictEqual(shown().length, 1)
	})

	it("takes a server only at a public https address, one thing at a time, and an app kira can connect", () => {
		const { offer, shown } = setUp()
		for (const server of ["http://tools.example.com/mcp", "https://10.0.0.1/mcp", "tools"]) {
			refused("BadInput", () => offer({ server }))
		}
		refused("BadInput", () => offer({}))
		refused("BadInput", () => offer({ app: "notes", server: "https://tools.example.com/mcp" }))
		refused("NotFound", () => offer({ app: "nothing" }))
		refused("NotAllowedHere", () => offer({ app: "odd" }))
		offer({ server: "https://tools.example.com/mcp" })
		assert.deepStrictEqual(
			shown().map(({ app, name, address }) => [app, name, address]),
			[[null, "tools.example.com", "https://tools.example.com/mcp"]],
		)
	})

	it(`waits at ${OFFERS_OPEN} open ones, and says a bot had read words from outside`, () => {
		const { offer, shown } = setUp()
		offer({ server: "https://one.example.com/mcp" }, { outside: true })
		for (let made = 1; made < OFFERS_OPEN; made += 1) {
			offer({ server: `https://more${made}.example.com/mcp` })
		}
		refused("TooMany", () => offer({ server: "https://last.example.com/mcp" }))
		assert.deepStrictEqual(
			shown()
				.filter((card) => card.outside)
				.map((card) => card.name),
			["one.example.com"],
		)
	})

	it("is the bot's to make for its own person, and nobody else's", () => {
		const { offer } = setUp()
		refused("NotYours", () => offer({ app: "notes" }, { for: BOB }))
	})
})
