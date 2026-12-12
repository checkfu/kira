import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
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
})
