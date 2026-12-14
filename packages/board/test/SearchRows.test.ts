import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

// SEEN: Search said "Nothing matches" for a table's row by its name ("walk row"), and for an
// automation by its name; it found issues, docs and projects.

const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.tables.create({ id: "t1", title: "Chores" }, person(ADA, 2), "k-t1")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(ADA, 3), "k-f1")
	board.tables.addField("t1", { id: "f_note", name: "Note", kind: "text" }, person(ADA, 4), "k-f2")
	board.tables.addRow(
		{ id: "r1", table: "t1", cells: { f_name: "Walk row", f_note: "every day" } },
		person(ADA, 5),
		"k-r1",
	)
	board.tables.addRow(
		{ id: "r2", table: "t1", cells: { f_name: "Feed the cat", f_note: "walk row first" } },
		person(ADA, 6),
		"k-r2",
	)
	board.tables.addRow(
		{ id: "r3", table: "t1", cells: { f_name: "Old walk row 100%" } },
		person(ADA, 7),
		"k-r3",
	)
	board.tables.editRow("r3", "archived", false, true, person(ADA, 8), "k-a3")
	board.automations.create({ id: "a1", title: "Weekly notes" }, person(ADA, 9), "k-a1")
	board.automations.create({ id: "a2", title: "Notes to the team" }, person(ADA, 10), "k-a2")
	return board
}

describe("a search", () => {
	it("finds a table's row by its name, with its table, archived ones last", () => {
		const found = seeded().search("walk row", 5, ADA)
		assert.deepStrictEqual(
			found.rows.map((row) => [row.id, row.title, row.tableTitle, row.archived]),
			[
				["r1", "Walk row", "Chores", false],
				["r3", "Old walk row 100%", "Chores", true],
			],
		)
		// a row whose other words hold them is not found by its name
		assert.isFalse(found.rows.some((row) => row.id === "r2"))
		// a % or _ asked is a character, not a pattern
		assert.deepStrictEqual(
			seeded()
				.search("100%", 5, ADA)
				.rows.map((row) => row.id),
			["r3"],
		)
		assert.deepStrictEqual(seeded().search("w_lk", 5, ADA).rows, [])
	})

	it("finds an automation by its name, a name that starts with the words first", () => {
		const found = seeded().search("notes", 5, ADA)
		assert.deepStrictEqual(
			found.automations.map((automation) => [automation.id, automation.title]),
			[
				["a2", "Notes to the team"],
				["a1", "Weekly notes"],
			],
		)
	})

	it("finds neither for no words", () => {
		const found = seeded().search("  ", 5, ADA)
		assert.deepStrictEqual([found.rows, found.automations], [[], []])
	})
})
