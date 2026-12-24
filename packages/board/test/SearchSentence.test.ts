import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

// SEEN: Search on "the walk went well and we are all ok to go on with it" answered "Couldn't load
// the results" on a deployed board: a table row's search bound the whole sentence as one LIKE
// pattern of 56 bytes, past the platform's 50. Words are matched one by one now, with no pattern.

const SENTENCE = "the walk went well and we are all ok to go on with it"

const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.issues.file(
		{ id: "i1", title: "We are all ok to go on with it: the walk went well, and" },
		person(ADA, 2),
		"k-i1",
	)
	board.issues.file({ id: "i2", title: "The walk went badly" }, person(ADA, 3), "k-i2")
	board.tables.create({ id: "t1", title: "Chores" }, person(ADA, 4), "k-t1")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(ADA, 5), "k-f1")
	board.tables.addField("t1", { id: "f_note", name: "Note", kind: "text" }, person(ADA, 6), "k-f2")
	board.tables.addRow(
		{
			id: "r1",
			table: "t1",
			cells: { f_name: "With it: the walk went well, we are all ok to go on and" },
		},
		person(ADA, 7),
		"k-r1",
	)
	// every word, but some only in another cell: after the one whose name holds them all
	board.tables.addRow(
		{
			id: "r2",
			table: "t1",
			cells: { f_name: "The walk went well", f_note: "and we are all ok to go on with it" },
		},
		person(ADA, 8),
		"k-r2",
	)
	return board
}

describe("a search of a whole sentence", () => {
	it("answers, finding what holds every word of it, wherever they stand", () => {
		const board = seeded()
		const found = board.search(SENTENCE, 5, ADA)
		assert.deepStrictEqual(
			found.issues.map((issue) => issue.id),
			["i1"],
		)
		assert.deepStrictEqual(
			found.rows.map((row) => row.id),
			["r1", "r2"],
		)
		assert.deepStrictEqual(
			board.issues.list({ text: SENTENCE }, { take: 10 }).entries.map((issue) => issue.id),
			["i1"],
		)
	})

	it("answers a word longer than a pattern could hold, and a % in it is a character", () => {
		const board = seeded()
		const long = `walk${"x".repeat(60)}%`
		board.tables.addRow(
			{ id: "r3", table: "t1", cells: { f_name: `a ${long} b` } },
			person(ADA, 9),
			"k-r3",
		)
		assert.deepStrictEqual(
			board.search(long, 5, ADA).rows.map((row) => row.id),
			["r3"],
		)
		assert.deepStrictEqual(
			board.search(`walk${"x".repeat(60)}_`, 5, ADA).rows.map((row) => row.id),
			[],
		)
	})
})
