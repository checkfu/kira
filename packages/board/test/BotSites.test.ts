import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { SITES_MOST, saysOf, siteNamed } from "../src/BotSites.ts"
import type { Sites } from "../src/BotSites.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { memory } from "./sqlite.ts"

// Which websites a bot may read, asks about or never reads: its person's list, and what it answers.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const COPY = `agent_${"b".repeat(32)}`
const CHAT = "chat_00000001"

const setUp = (sql = memory()) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Look it up" }, person(ADA, 4))
	return board
}
const page = (url: string) => ({ tool: "web_fetch", input: JSON.stringify({ url }, null, 2) })

describe("a bot's list of websites", () => {
	it("names a site however its person typed it, and nothing that is none", () => {
		for (const typed of [
			"example.com",
			" https://www.Example.com/a?b#c ",
			"http://example.com:8080",
			"example.com.",
			"https://example.com/@ada",
		]) {
			assert.strictEqual(siteNamed(typed), "example.com", typed)
		}
		for (const typed of [
			"",
			"example",
			"com",
			"two words.com",
			// as some browsers write the one before
			"two%20words.com",
			"a..com",
			"mailto:a@example.com",
			"a@example.com",
			"https://bank.test@example.com/",
			"ftp://a.com",
		]) {
			assert.isUndefined(siteNamed(typed), typed)
		}
	})

	it("goes by the site, or the nearest above it that is named", () => {
		const sites: Sites = [
			{ host: "example.com", says: "block" },
			{ host: "docs.example.com", says: "allow" },
			{ host: "bank.test", says: "ask" },
		]
		for (const [address, says] of [
			["https://example.com/a", "block"],
			["https://WWW.example.com./", "block"],
			["https://shop.example.com:8443", "block"],
			["https://docs.example.com@example.com/", "block"],
			["https://docs.example.com/x", "allow"],
			["https://a.docs.example.com/x", "allow"],
			["https://bank.test", "ask"],
			["https://notexample.com", "allow"],
			["https://example.com.elsewhere.test", "allow"],
			["not an address", "ask"],
			["", "ask"],
		] as const) {
			assert.strictEqual(saysOf(sites, address), says, address)
		}
		assert.strictEqual(saysOf([], "not an address"), "allow")
	})

	it("is changed a site at a time by its person alone, told to the bot, kept in a copy, and undone", () => {
		const board = setUp()
		const edit = (host: string, says: "allow" | "ask" | "block" | null, by = ADA, at = 5) =>
			board.hosted.edit(MAX, { sites: [{ host, says }] }, person(by, at))
		edit("example.com", "block")
		edit("bank.test", "ask", ADA, 6)
		const both = [
			{ host: "bank.test", says: "ask" },
			{ host: "example.com", says: "block" },
		] as const
		assert.deepStrictEqual(board.hosted.get(MAX)?.sites, both)
		assert.isTrue(board.hosted.get(MAX)?.behind)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 7))
		assert.strictEqual(
			refusedAs(() => edit("example.com", null, BOB, 8)),
			"NotYours",
		)
		board.copyBot(MAX, COPY, "UTC", person(ADA, 9), null)
		assert.deepStrictEqual(board.hosted.get(COPY)?.sites, both)

		edit("example.com", null, ADA, 10)
		assert.deepStrictEqual(board.hosted.get(MAX)?.sites, [{ host: "bank.test", says: "ask" }])
		const last = board.line(board.lastLine())
		assert.strictEqual(last?.field, "sites")
		const itself: Actor = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: 11 }
		assert.strictEqual(
			refusedAs(() => board.undo(last?.seq ?? 0, itself, "u1")),
			"PeopleOnly",
		)
		board.undo(last?.seq ?? 0, person(ADA, 12), "u2")
		assert.deepStrictEqual(board.hosted.get(MAX)?.sites, both)
	})

	it("holds no more than its most, and only websites", () => {
		const board = setUp()
		const many = Array.from({ length: SITES_MOST }, (_, at) => ({
			host: `s${at}.test`,
			says: "block" as const,
		}))
		board.hosted.edit(MAX, { sites: many }, person(ADA, 5))
		assert.throws(
			() =>
				board.hosted.edit(MAX, { sites: [{ host: "more.test", says: "block" }] }, person(ADA, 6)),
			"websites at most",
		)
		assert.throws(
			() =>
				board.hosted.edit(
					MAX,
					{ sites: [{ host: "https://a.test/", says: "block" }] },
					person(ADA, 7),
				),
			"can't be used here",
		)
		assert.strictEqual(board.hosted.get(MAX)?.sites.length, SITES_MOST)
	})

	it("answers a page it settles, and leaves every other call to the person", () => {
		const board = setUp()
		board.hosted.edit(
			MAX,
			{
				sites: [
					{ host: "example.com", says: "block" },
					{ host: "bank.test", says: "ask" },
				],
			},
			person(ADA, 5),
		)
		const answer = (call: ReturnType<typeof page>) => board.botSites.answer(CHAT, call)?._tag
		assert.strictEqual(answer(page("https://example.com/a")), "Blocked")
		assert.strictEqual(answer(page("https://news.test")), "Allowed")
		assert.isUndefined(answer(page("https://bank.test")))
		assert.isUndefined(answer({ ...page("https://news.test"), tool: "bash" }))
		// an address cut short can't be made out
		assert.isUndefined(answer({ tool: "web_fetch", input: '{"url": "https://news.te…' }))
		// the list let go of while a conversation still has its pages held
		for (const host of ["example.com", "bank.test"]) {
			board.hosted.edit(MAX, { sites: [{ host, says: null }] }, person(ADA, 6))
		}
		assert.strictEqual(answer(page("https://example.com/a")), "Allowed")
	})

	it("answers nothing for a conversation on its person's own machine", () => {
		const sql = memory()
		const board = setUp(sql)
		board.hosted.attach(CHAT, "sesn_1", 5)
		board.hosted.stood(CHAT, "waiting", 6)
		assert.strictEqual(board.botSites.answer(CHAT, page("https://news.test"))?._tag, "Allowed")
		assert.deepStrictEqual(
			board.botSites.waiting().map(({ chat }) => chat),
			[CHAT],
		)
		sql.run(
			"INSERT INTO machines (id, owner, name, connected_at) VALUES ('mini', ?, 'Mini', 1)",
			ADA,
		)
		sql.run("UPDATE code_sessions SET machine = 'mini' WHERE id = ?", CHAT)
		assert.isUndefined(board.botSites.answer(CHAT, page("https://news.test")))
		assert.deepStrictEqual(board.botSites.waiting(), [])
	})
})
