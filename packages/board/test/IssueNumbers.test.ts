import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import { makeBoard } from "../src/Board.ts"
import { ISSUE_COUNTER, takeNumber } from "../src/Issues.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

describe("issues by their numbers", () => {
	it("reads the named issues in one read: archived ones when asked, and none for a number that is not there", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		for (const n of [1, 2, 3, 4]) {
			board.issues.file({ id: `t${n}`, title: `Issue ${n}` }, person(ADA, 10 + n), `k${n}`)
		}
		board.issues.edit("t3", "archived", false, true, person(ADA, 20), "a3")
		const numbers = (filter: Parameters<typeof board.issues.list>[0]) =>
			board.issues.list(filter, { take: 100 }).entries.map((issue) => issue.number)
		assert.deepStrictEqual(numbers({ numbers: [2, 4, 99] }), [4, 2])
		assert.deepStrictEqual(numbers({ numbers: [3] }), [])
		assert.deepStrictEqual(numbers({ numbers: [3, 1], archived: true }), [3, 1])
		assert.deepStrictEqual(numbers({ numbers: [] }), [])
		// with the other filters, it only narrows
		assert.deepStrictEqual(numbers({ numbers: [1, 2], statuses: ["done"] }), [])
	})

	it("a search for a key or a bare number puts that issue first, not a later one whose words hold the number", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.issues.file({ id: "t1", title: "Fix the login" }, person(ADA, 11), "k1")
		board.issues.file({ id: "t2", title: "Ship the export" }, person(ADA, 12), "k2")
		board.issues.file({ id: "t3", title: "Retry the 2 failed jobs" }, person(ADA, 13), "k3")
		const first = (text: string) => board.search(text, 5, ADA).issues[0]?.number
		assert.strictEqual(first("KIR-2"), 2)
		assert.strictEqual(first("kir2"), 2)
		assert.strictEqual(first("2"), 2)
		// the words still find what holds them, after the issue the number names
		assert.deepStrictEqual(
			board.search("2", 5, ADA).issues.map((issue) => issue.number),
			[2, 3],
		)
	})

	it("keeps each issue's counter beside its number, and a new key goes on from the highest number stored under it", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		for (const n of [1, 2, 3]) {
			board.issues.file({ id: `t${n}`, title: `Issue ${n}` }, person(ADA, 10 + n), `k${n}`)
		}
		board.issues.import(
			{ id: "old", title: "From before", number: 40, filedAt: 5 },
			person(ADA, 20),
			"k-old",
		)
		const kept = () =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, counter: Schema.String, number: Schema.Int }),
				"SELECT id, counter, number FROM issues ORDER BY number",
			)
		assert.deepStrictEqual(kept(), [
			{ id: "t1", counter: ISSUE_COUNTER, number: 1 },
			{ id: "t2", counter: ISSUE_COUNTER, number: 2 },
			{ id: "t3", counter: ISSUE_COUNTER, number: 3 },
			{ id: "old", counter: ISSUE_COUNTER, number: 40 },
		])
		// an import's number moves the counter on, so the next filed issue never takes it
		assert.strictEqual(
			board.issues.file({ id: "t4", title: "Next" }, person(ADA, 21), "k4").number,
			41,
		)
		// the existing team's issues move to its own key: it starts after their highest, and
		// every number stays as it was
		sql.run("UPDATE issues SET counter = 'team:core'")
		assert.strictEqual(takeNumber(sql, "team:core"), 42)
		assert.strictEqual(takeNumber(sql, "team:core"), 43)
		assert.deepStrictEqual(
			kept().map((issue) => issue.number),
			[1, 2, 3, 40, 41],
		)
		// the workspace's key keeps its own count; a key nothing was stored under starts at one
		assert.strictEqual(takeNumber(sql, ISSUE_COUNTER), 42)
		assert.strictEqual(takeNumber(sql, "team:new"), 1)
		// a counter left behind the numbers stored under it catches up instead of reusing one
		sql.run("UPDATE counters SET last = 2 WHERE name = 'team:core'")
		assert.strictEqual(takeNumber(sql, "team:core"), 42)
	})
})
