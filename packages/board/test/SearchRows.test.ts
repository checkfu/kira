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
	it("matches Greek sigma in both directions and keeps the original matching cell", () => {
		const board = seeded()
		board.tables.addRow(
			{ id: "r4", table: "t1", cells: { f_name: "κόσμος", f_note: "ΚΟΣΜΟΣ" } },
			person(ADA, 11),
			"k4",
		)
		board.tables.addRow(
			{ id: "r5", table: "t1", cells: { f_name: "κοσμος" } },
			person(ADA, 12),
			"k5",
		)
		for (const query of ["ΚΟΣΜΟΣ", "κοσμος", "κοσμοσ"]) {
			assert.deepStrictEqual(
				board.search(query, 5, ADA).rows.map(({ id, cell }) => [id, cell]),
				[
					["r5", null],
					["r4", { column: "Note", line: "ΚΟΣΜΟΣ" }],
				],
			)
		}
	})
	it("shows literal numbering and all matching tags in cell previews", () => {
		const board = seeded()
		board.tables.addField(
			"t1",
			{
				id: "tags",
				name: "Tags",
				kind: "multi",
				choices: [{ name: "Finance" }, { name: "Outreach" }],
			},
			person(ADA, 11),
			"k-tags",
		)
		board.tables.addRow(
			{
				id: "r4",
				table: "t1",
				cells: { f_name: "Delivery", f_note: "4783. Pine Street", tags: "Finance\nOutreach" },
			},
			person(ADA, 12),
			"k-r4",
		)
		assert.deepStrictEqual(board.search("4783", 5, ADA).rows[0]?.cell, {
			column: "Note",
			line: "4783. Pine Street",
		})
		assert.deepStrictEqual(board.search("Finance Outreach", 5, ADA).rows[0]?.cell, {
			column: "Tags",
			line: "Finance, Outreach",
		})
	})

	it("finds accented names and words from another alphabet in a second cell across case", () => {
		const board = seeded()
		board.tables.addRow(
			{ id: "r4", table: "t1", cells: { f_name: "Été", f_note: "Новый день" } },
			person(ADA, 11),
			"k-r4",
		)
		assert.strictEqual(board.search("été", 5, ADA).rows[0]?.title, "Été")
		assert.deepStrictEqual(board.search("ÉTÉ НОВЫЙ", 5, ADA).rows[0]?.cell, {
			column: "Note",
			line: "Новый день",
		})
	})

	it("finds a table's row by a word in any cell, names first, and says which cell", () => {
		const found = seeded().search("walk row", 5, ADA)
		assert.deepStrictEqual(
			found.rows.map((row) => [row.id, row.title, row.tableTitle, row.archived]),
			[
				["r1", "Walk row", "Chores", false],
				["r2", "Feed the cat", "Chores", false],
				["r3", "Old walk row 100%", "Chores", true],
			],
		)
		assert.deepStrictEqual(
			found.rows.map((row) => row.cell),
			[null, { column: "Note", line: "walk row first" }, null],
		)
		// a % or _ asked is a character, not a pattern
		assert.deepStrictEqual(
			seeded()
				.search("100%", 5, ADA)
				.rows.map((row) => row.id),
			["r3"],
		)
		assert.deepStrictEqual(seeded().search("w_lk", 5, ADA).rows, [])
	})

	it("finds a row by words of several cells, and reads its name first however old", () => {
		const board = seeded()
		assert.deepStrictEqual(
			board.search("cat walk", 5, ADA).rows.map(({ id, cell }) => [id, cell?.line]),
			[["r2", "walk row first"]],
		)
		// newer rows that hold a word elsewhere never push out the one that is called by it
		for (let n = 0; n < 250; n += 1) {
			board.tables.addRow(
				{ id: `n${n}`, table: "t1", cells: { f_name: `Row ${n}`, f_note: "every day" } },
				person(ADA, 20 + n),
				`k-n${n}`,
			)
		}
		board.tables.addRow(
			{ id: "r4", table: "t1", cells: { f_name: "Every morning" } },
			person(ADA, 4),
			"k-r4",
		)
		assert.strictEqual(board.search("every", 5, ADA).rows[0]?.id, "r4")
	})

	it("looks in no retired column, and in no cell that keeps an id", () => {
		const board = seeded()
		board.tables.addField("t1", { id: "f_who", name: "Who", kind: "person" }, person(ADA, 10), "k3")
		board.tables.addField(
			"t1",
			{ id: "f_link", name: "About", kind: "link" },
			person(ADA, 11),
			"k4",
		)
		board.tables.setCells(
			"r2",
			{ f_who: null, f_link: null },
			{ f_who: ADA, f_link: { type: "table", id: "t1" } },
			person(ADA, 12),
			"k5",
		)
		assert.deepStrictEqual(board.search("example.com", 5, ADA).rows, [])
		assert.deepStrictEqual(board.search("t1", 5, ADA).rows, [])
		board.tables.editField("t1", "f_note", { retired: true }, person(ADA, 13), "k6")
		assert.deepStrictEqual(
			board.search("walk row", 5, ADA).rows.map(({ id }) => id),
			["r1", "r3"],
		)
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
