import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

// A word shorter than three letters is looked for in the title itself, not the index. A deployed
// board binds at most 100 values in one statement: the 200 letters a search may send hold 100 such
// words, and they are bound as one value.

describe("a search of many short words", () => {
	it("counts characters as the trigram index does, including emoji", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.issues.file({ id: "i1", title: "Release 🚀B 🪴🌱" }, person(ADA, 2), "k-i1")
		for (const text of ["🚀B", "🪴🌱", "release 🚀B"]) {
			assert.deepStrictEqual(
				board.search(text, 5, ADA).issues.map((issue) => issue.id),
				["i1"],
			)
		}
	})

	it("finds what holds them all, in one statement each", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.issues.file({ id: "i1", title: "x marks it" }, person(ADA, 2), "k-i1")
		board.issues.file({ id: "i2", title: "nothing here" }, person(ADA, 3), "k-i2")
		board.issues.file({ id: "i3", title: "up 5% today" }, person(ADA, 4), "k-i3")
		board.issues.file({ id: "i4", title: "up 50 today" }, person(ADA, 5), "k-i4")
		// a % asked is a character, not a pattern; every short word must be there
		assert.deepStrictEqual(
			board.issues.list({ text: "5%" }, { take: 10 }).entries.map((issue) => issue.id),
			["i3"],
		)
		assert.deepStrictEqual(
			board.issues.list({ text: "x it" }, { take: 10 }).entries.map((issue) => issue.id),
			["i1"],
		)
		const words = Array.from({ length: 100 }, () => "x").join(" ")
		assert.strictEqual(words.length, 199)
		const found = board.search(words, 5, ADA)
		assert.deepStrictEqual(
			found.issues.map((issue) => issue.id),
			["i1"],
		)
		assert.deepStrictEqual(
			board.issues.list({ text: words }, { take: 10 }).entries.map((issue) => issue.id),
			["i1"],
		)
	})
})

describe("a short word in a doc's text", () => {
	it("is found where the long ones are: in the title and the text", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create(
			{ id: "d1", title: "Suggest probe", text: "Gamma line edited by person" },
			person(ADA, 2),
			"k-d1",
		)
		board.docs.create(
			{ id: "d2", title: "Other", text: "Delta line edited alone" },
			person(ADA, 3),
			"k-d2",
		)
		const found = (text: string) => board.docs.list({ text, kind: "doc" }).map((doc) => doc.id)
		assert.deepStrictEqual(found("edited by person"), ["d1"])
		assert.deepStrictEqual(found("by"), ["d1"])
		assert.deepStrictEqual(found("edited person"), ["d1"])
		assert.deepStrictEqual(found("by alone"), [])
	})
})
