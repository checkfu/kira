import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { MESSAGES_A_PAGE } from "../src/Messages.ts"
import type { PageFrom, PageWay } from "../src/Messages.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-638. A channel is read a page at a time, going out both ways from where the visit starts.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const NEWEST: PageFrom = { _tag: "Newest" }

/** A board whose reads are kept: how many rows each answered, and how SQLite finds them. */
const watched = () => {
	const sql = memory()
	const asked: Array<{ readonly rows: number; readonly plan: string }> = []
	const spy: Sql = {
		...sql,
		all: (query, ...binds) => {
			const found = sql.all(query, ...binds)
			asked.push({
				rows: found.length,
				plan: JSON.stringify(sql.all(`EXPLAIN QUERY PLAN ${query}`, ...binds)),
			})
			return found
		},
	}
	const board = makeBoard(spy)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.channels.create({ id: "c1", title: "general" }, person(ADA, 1), "c1")
	return { board, sql, asked }
}

/** `count` messages in c1, said at 1, 2, 3 …, named m00001 …; every tenth is a reply to the one before. */
const said = (sql: Sql, count: number) =>
	sql.run(
		`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
		INSERT INTO messages (id, home_type, home, parent, author, by, body, created_at, updated_at)
		SELECT printf('m%05d', i), 'channel', 'c1',
			CASE WHEN i % 10 = 0 THEN printf('m%05d', i - 1) END, ?, ?, 'words', i, i FROM n`,
		count,
		ADA,
		ADA,
	)

/** Every page one way, to the channel's end: each page's ids. */
const pages = (board: ReturnType<typeof makeBoard>, from: PageFrom, way: PageWay) => {
	const read: Array<ReadonlyArray<string>> = []
	let page = board.messages.page("c1", from, way, null)
	read.push(page.messages.map((message) => message.id))
	while (page.next !== null) {
		page = board.messages.page("c1", from, way, page.next)
		read.push(page.messages.map((message) => message.id))
	}
	return read
}

describe("a channel's pages", () => {
	it("of 50,000 messages: the newest, in one bounded read that goes through an index", () => {
		const { board, sql, asked } = watched()
		said(sql, 50_000)
		asked.length = 0
		const page = board.messages.page("c1", NEWEST, "older", null)
		const replies = board.messages.repliesTo(page.messages.map((message) => message.id))
		assert.lengthOf(page.messages, MESSAGES_A_PAGE)
		assert.strictEqual(page.messages[0]?.id, "m49999")
		assert.deepStrictEqual(replies.get("m49999"), { count: 1, lastAt: 50_000, authors: [ADA] })
		assert.lengthOf(asked, 2)
		assert.isAtMost(
			asked.reduce((sum, each) => sum + each.rows, 0),
			MESSAGES_A_PAGE * 2 + 1,
		)
		for (const { plan } of asked) {
			assert.notMatch(plan, /SCAN messages/u)
			assert.match(plan, /USING INDEX messages_(firsts|parent)/u)
		}
		assert.match(asked[0]?.plan ?? "", /messages_firsts \(home_type=\? AND home=\? AND/u)
		assert.notMatch(asked[0]?.plan ?? "", /ORDER BY/u)
	})

	it("both ways from any start hold every message once, in order, and no reply", () => {
		const { board, sql } = watched()
		said(sql, 400)
		const all = board.messages
			.thread("channel", "c1")
			.filter((message) => message.parent === null)
			.map((message) => message.id)
		for (const from of [
			NEWEST,
			{ _tag: "Seen", at: 0 },
			{ _tag: "Seen", at: 200 },
			{ _tag: "Seen", at: 400 },
			{ _tag: "At", message: "m00001" },
			{ _tag: "At", message: "m00201" },
		] satisfies ReadonlyArray<PageFrom>) {
			const older = pages(board, from, "older").flat()
			const newer = pages(board, from, "newer").flat()
			assert.deepStrictEqual([...older.toReversed(), ...newer], all, JSON.stringify(from))
		}
	})

	it("leave out none of the messages said at one moment", () => {
		const { board, sql } = watched()
		said(sql, 300)
		sql.run("UPDATE messages SET created_at = 7")
		const older = pages(board, NEWEST, "older").flat()
		assert.lengthOf(older, 270)
		assert.strictEqual(new Set(older).size, 270)
	})

	it("start after what was seen: the first newer message is the first unread one", () => {
		const { board, sql } = watched()
		said(sql, 400)
		const newer = board.messages.page("c1", { _tag: "Seen", at: 250 }, "newer", null)
		const older = board.messages.page("c1", { _tag: "Seen", at: 250 }, "older", null)
		assert.strictEqual(newer.messages[0]?.id, "m00251")
		assert.strictEqual(older.messages[0]?.id, "m00249")
	})

	it("start at a message, or at its thread's first for a reply; one that isn't here reads the newest", () => {
		const { board, sql } = watched()
		said(sql, 400)
		const first = (message: string, way: PageWay) =>
			board.messages.page("c1", { _tag: "At", message }, way, null).messages[0]?.id
		assert.strictEqual(first("m00201", "newer"), "m00201")
		assert.strictEqual(first("m00200", "newer"), "m00199")
		assert.strictEqual(first("gone", "older"), "m00399")
		assert.isUndefined(first("gone", "newer"))
	})

	it("say what each thread holds: how many stand, when last, and who answered first", () => {
		const { board } = watched()
		for (const [at, who] of [ADA, BOB, ADA, "cat@example.com", "dan@example.com"].entries()) {
			if (board.people.list().every((member) => member.email !== who)) {
				board.people.invite(who, person(ADA, 1))
				board.people.join(who, who, person(who, 1))
			}
			board.messages.post(
				{
					id: `r${at}`,
					homeType: "channel",
					home: "c1",
					parent: at === 0 ? null : "r0",
					body: "words",
				},
				person(who, 10 + at),
				`r${at}`,
			)
		}
		board.messages.edit("r4", "archived", false, true, person("dan@example.com", 20), "x")
		assert.deepStrictEqual(board.messages.repliesTo(["r0"]).get("r0"), {
			count: 3,
			lastAt: 13,
			authors: [BOB, ADA, "cat@example.com"],
		})
		assert.deepStrictEqual(
			board.messages.withReplies("r0").map((message) => message.id),
			["r0", "r1", "r2", "r3", "r4"],
		)
	})
})
