import type { TableField } from "@kira/board/DataTables"
import { assert, describe, it } from "vitest"
import { leftOutNote, pastedNote, pastedRows } from "../src/PastedRows.ts"

// Rows pasted from a spreadsheet, read as cells of the table's fields.

const field = (
	id: string,
	name: string,
	kind: TableField["kind"],
	retired = false,
): TableField => ({
	id,
	name,
	kind,
	choices: [],
	retired,
})
const FIELDS = [
	field("f_name", "Name", "text"),
	field("f_size", "Size", "number"),
	field("f_old", "Old", "text", true),
	field("f_link", "Link", "link"),
]
const WITH_DATES = [
	field("f_name", "Name", "text"),
	field("f_size", "Size", "number"),
	{ ...field("f_day", "Day", "date") },
	{ ...field("f_state", "State", "status"), choices: [{ id: "c1", name: "Done" }] },
]

describe("pasted rows", () => {
	// SEEN in a walk (KIR-1251): a cell with a line break became two rows, and quotes stayed as
	// typed. A spreadsheet writes such a cell in quotes, a doubled quote standing for one.
	it("read a quoted cell as a spreadsheet writes it: its line break kept, its quotes taken off", () => {
		const notes = [field("f_name", "Name", "text"), field("f_notes", "Notes", "text")]
		const pasted = pastedRows(
			'Name\tNotes\nWater\t"first line\nsecond line"\nPower\t"He said ""hi"""\nGas\t"one, two"\n',
			notes,
		)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "Water", f_notes: "first line\nsecond line" },
			{ f_name: "Power", f_notes: 'He said "hi"' },
			{ f_name: "Gas", f_notes: "one, two" },
		])
	})

	it("rejects two columns for one field before either value can be lost", () => {
		const pasted = pastedRows("Name\tOther\tSize\tSize\nA\tX\t20\t40", FIELDS)
		assert.deepStrictEqual(pasted.rows, [])
		assert.include(pasted.conflict ?? "", "Columns 3 and 4 both match Size")
	})

	it("stops at the first value with no column, with or without headings", () => {
		for (const headings of ["", "Name\tSize\n", "Name\tSize\t\n"]) {
			const pasted = pastedRows(`${headings}Draw\t2\t\nShip\t4\tHigh`, FIELDS.slice(0, 2))
			assert.deepStrictEqual(pasted.rows, [])
			assert.include(pasted.conflict ?? "", "Row 2, column 3")
		}
	})

	it("ignores empty extra cells while keeping later columns aligned", () => {
		const pasted = pastedRows("Name\t\tSize\nDraw\t\t2\t\nShip\t \t4", FIELDS)
		assert.deepStrictEqual(pasted.unknown, [])
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "Draw", f_size: 2 },
			{ f_name: "Ship", f_size: 4 },
		])
	})

	it("stops before large integers become indistinguishable in a number field", () => {
		for (const value of [
			"9007199254740992",
			"9007199254740993",
			"-9,007,199,254,740,993",
			"1e16",
		]) {
			const pasted = pastedRows(`Size\tName\n1\tDraw\n${value}\tShip`, FIELDS)
			assert.deepStrictEqual(pasted.rows, [])
			assert.include(pasted.conflict ?? "", "Size in row 2")
			assert.include(pasted.conflict ?? "", "text column")
		}
	})

	it("keeps long identifiers as text and safe integers as numbers", () => {
		const pasted = pastedRows(
			"9007199254740992\t9007199254740991\n9007199254740993\t-9007199254740991",
			FIELDS,
		)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "9007199254740992", f_size: Number.MAX_SAFE_INTEGER },
			{ f_name: "9007199254740993", f_size: Number.MIN_SAFE_INTEGER },
		])
	})

	it("follow a first line that names the fields, in any order, leaving out names it doesn't know", () => {
		const pasted = pastedRows("size\tName\tColour\n1,200\tWrite\tred\n\n\tShip\tblue\n", FIELDS)
		assert.deepStrictEqual(
			pasted.columns.map((each) => each.id),
			["f_size", "f_name"],
		)
		assert.deepStrictEqual(pasted.unknown, ["Colour"])
		assert.deepStrictEqual(pasted.rows, [
			{ f_size: 1200, f_name: "Write" },
			{ f_size: null, f_name: "Ship" },
		])
	})

	it("go in the live fields' order without a first line of names", () => {
		const pasted = pastedRows("Write\t2\r\nShip\t3", FIELDS)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "Write", f_size: 2 },
			{ f_name: "Ship", f_size: 3 },
		])
	})

	it("leave a cell its field can't read empty, and say which: the rest of the paste goes in", () => {
		const pasted = pastedRows("Write\tlots\r\nShip\t3\nPlan\t?", FIELDS)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "Write", f_size: null },
			{ f_name: "Ship", f_size: 3 },
			{ f_name: "Plan", f_size: null },
		])
		assert.deepStrictEqual(pasted.unread, [
			{ row: 1, field: "Size", kind: "number" },
			{ row: 3, field: "Size", kind: "number" },
		])
	})

	it("leaves malformed number cells empty without changing grouped decimals", () => {
		const pasted = pastedRows(
			"Name\tSize\nA\t12,50\nB\t1,2,3\nC\t1,234.56\nD\t,\nE\t-1,234,567.5\nF\t.25\nG\t2e3",
			FIELDS,
		)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_size"]),
			[null, null, 1234.56, null, -1_234_567.5, 0.25, 2000],
		)
		assert.deepStrictEqual(
			pasted.unread,
			[1, 2, 4].map((row) => ({ row, field: "Size", kind: "number" })),
		)
	})

	it("identifies impossible dates in the affected column and keeps leap day", () => {
		const pasted = pastedRows("Name\tDay\nA\t2026-02-29\nB\t2026-04-31\nC\t2028-02-29", WITH_DATES)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_day"]),
			[null, null, "2028-02-29"],
		)
		assert.deepStrictEqual(
			pasted.unread,
			[1, 2].map((row) => ({ row, field: "Day", kind: "date" })),
		)
	})

	it("read a date and a choice only as the field takes them", () => {
		const pasted = pastedRows(
			"Name\tDay\tState\nA\t2026-03-04\tDone\nB\tMarch 4\tDone\nC\t2026-03-05\tLater",
			WITH_DATES,
		)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "A", f_day: "2026-03-04", f_state: "Done" },
			{ f_name: "B", f_day: null, f_state: "Done" },
			{ f_name: "C", f_day: "2026-03-05", f_state: null },
		])
		assert.deepStrictEqual(pasted.unread, [
			{ row: 2, field: "Day", kind: "date" },
			{ row: 3, field: "State", kind: "status" },
		])
	})
})

// SEEN: three rows, all there, still said they were on their way "a thousand at a time"
describe("what a paste that was taken says", () => {
	it("says it is done, unless the rows come in parts", () => {
		assert.strictEqual(pastedNote(1), "Pasted 1 row.")
		assert.strictEqual(pastedNote(1000), "Pasted 1,000 rows.")
		assert.strictEqual(
			pastedNote(1001),
			"Bringing in 1,001 rows: they show here a thousand at a time.",
		)
	})
})

describe("what a paste left out, said", () => {
	it("says how many cells and in which rows, one line", () => {
		assert.strictEqual(
			leftOutNote([
				{ row: 3, field: "Age", kind: "number" },
				{ row: 7, field: "Age", kind: "number" },
			]),
			"2 cells in rows 3 and 7 weren't numbers, and were left empty.",
		)
		assert.strictEqual(
			leftOutNote([{ row: 2, field: "Day", kind: "date" }]),
			"1 cell in row 2 wasn't a date, and was left empty.",
		)
	})

	it("names the first rows and counts the rest", () => {
		const many = [1, 2, 3, 4, 5, 6, 7].map((row) => ({
			row,
			field: "Age",
			kind: "number" as const,
		}))
		assert.strictEqual(
			leftOutNote(many),
			"7 cells in rows 1, 2, 3, 4, 5 and 2 more weren't numbers, and were left empty.",
		)
	})

	it("joins what two kinds left out, and says nothing when nothing was", () => {
		assert.strictEqual(
			leftOutNote([
				{ row: 1, field: "Age", kind: "number" },
				{ row: 2, field: "Day", kind: "date" },
			]),
			"1 cell in row 1 wasn't a number; 1 cell in row 2 wasn't a date. They were left empty.",
		)
		assert.strictEqual(leftOutNote([]), "")
	})
})
