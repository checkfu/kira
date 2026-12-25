import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A list that reads only the newest of what there is says the same as one that reads it all.

const ADA = "ada@example.com"
const BEN = "ben@example.com"

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1), true)
	board.channels.create({ id: "c", title: "General", description: "" }, person(ADA, 2), "c")
	return { sql, board }
}

describe("a workspace where much was said", () => {
	it("finds what was said long ago as well as what was said last, the newest first", () => {
		const { sql, board } = setUp()
		// 6,000 messages, one a second: "early" in the first five, "often" in every hundredth
		sql.run(
			`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6000)
			INSERT INTO messages (id, home_type, home, author, by, body, created_at, updated_at)
			SELECT 'm' || i, 'channel', 'c', ?1, ?1,
				CASE WHEN i <= 5 THEN 'early' WHEN i % 100 = 0 THEN 'often' ELSE 'words' END, i * 1000, i * 1000 FROM n`,
			ADA,
		)
		const found = (text: string, take: number) =>
			board.messages.find(text, take, ADA).map(({ id }) => id)
		assert.deepStrictEqual(found("early", 20), ["m5", "m4", "m3", "m2", "m1"])
		assert.deepStrictEqual(found("early", 2), ["m5", "m4"])
		assert.deepStrictEqual(found("often", 3), ["m6000", "m5900", "m5800"])
		// more than the newest hold: the page goes on into the rest
		assert.deepStrictEqual(
			found("often", 55),
			Array.from({ length: 55 }, (_, at) => `m${6000 - at * 100}`),
		)
		assert.deepStrictEqual(
			board.messages.find("early", 2, ADA, "c").map(({ id }) => id),
			["m5", "m4"],
		)
	})

	it("shows the newest of an inbox nobody clears, and counts them all", () => {
		const { board } = setUp()
		for (let at = 1; at <= 203; at += 1) {
			board.issues.file(
				{ id: `t${at}`, title: `Task ${at}`, assignee: ADA },
				person(BEN, 100 + at),
				`t${at}`,
			)
		}
		const { entries, unread } = board.notices.inbox(ADA)
		assert.strictEqual(unread.all, 203)
		assert.strictEqual(entries.length, 200)
		assert.deepStrictEqual([entries[0]?.title, entries.at(-1)?.title], ["Task 4", "Task 203"])
		board.issues.edit("t203", "archived", false, true, person(BEN, 400), "gone")
		const after = board.notices.inbox(ADA)
		assert.strictEqual(after.unread.all, 202)
		assert.deepStrictEqual(
			[after.entries[0]?.title, after.entries.at(-1)?.title],
			["Task 3", "Task 202"],
		)
	})
})
