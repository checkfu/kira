import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An issue's points: 1, 2, 3, 5 or 8, or none. A field like the others: filed with, changed with a
// line of history that can be undone, and read back by lists.

const ADA = "ada@example.com"

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.issues.file({ id: "a", title: "Sized", estimate: 5 }, person(ADA, 2), "k1")
	made.issues.file({ id: "b", title: "Unsized" }, person(ADA, 3), "k2")
	return made
}

const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("an issue's estimate", () => {
	it("is filed with, and none when left out", () => {
		const made = board()
		assert.strictEqual(made.issues.get("a")?.estimate, 5)
		assert.isNull(made.issues.get("b")?.estimate)
		assert.deepStrictEqual(
			made.issues.list({}, { order: "oldest", take: 9 }).entries.map((each) => each.estimate),
			[5, null],
		)
	})

	it("is changed from what it was, one of the points or none, and a line of history says so", () => {
		const made = board()
		made.issues.edit("b", "estimate", null, 3, person(ADA, 10), "e1")
		assert.strictEqual(made.issues.get("b")?.estimate, 3)
		made.issues.edit("b", "estimate", 3, null, person(ADA, 11), "e2")
		assert.isNull(made.issues.get("b")?.estimate)
		assert.deepStrictEqual(
			made.activity("issue", "b").map((line) => line.field),
			["created", "estimate", "estimate"],
		)
	})

	it("is only one of the points, and a change told what it was is refused when it was not", () => {
		const made = board()
		assert.strictEqual(
			refusedAs(() => made.issues.edit("b", "estimate", null, 4, person(ADA, 10), "e1")),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => made.issues.edit("a", "estimate", 3, 8, person(ADA, 10), "e2")),
			"Changed",
		)
		assert.strictEqual(made.issues.get("a")?.estimate, 5)
	})

	it("is undone with the line that set it", () => {
		const made = board()
		made.issues.edit("b", "estimate", null, 8, person(ADA, 10), "e1")
		const seq = made.activity("issue", "b").at(-1)?.seq ?? 0
		made.undo(seq, person(ADA, 11), "u1")
		assert.isNull(made.issues.get("b")?.estimate)
	})

	it("keeps issues together by their points, the smallest first, none last", () => {
		const made = board()
		made.issues.file({ id: "c", title: "Small", estimate: 1 }, person(ADA, 4), "k3")
		const grouped = made.issues.list({}, { order: "oldest", group: "estimate", take: 9 }).entries
		assert.deepStrictEqual(
			grouped.map((each) => each.estimate),
			[1, 5, null],
		)
	})
})
