import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { LINES_LOOKED_AT } from "../src/RowsMoved.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

/** Two tables: one of plain rows, one whose rows link to issues. */
const tasks = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.tables.create({ id: "t1", title: "Tasks" }, ada(2), "t1")
	board.tables.addField("t1", { id: "name", name: "Name", kind: "text" }, ada(3), "f1")
	board.tables.create({ id: "t2", title: "Others" }, ada(4), "t2")
	board.tables.addField("t2", { id: "about", name: "About", kind: "link" }, ada(5), "f2")
	for (let n = 0; n < 5; n++) {
		board.tables.addRow(
			{ id: `r${n}`, table: "t1", cells: { name: `Row ${n}` } },
			ada(10 + n),
			`r${n}`,
		)
	}
	return board
}
const mark = (board: ReturnType<typeof tasks>) => board.tables.rows("t1", { take: 1 }).mark

describe("what moved in a table since it was read", () => {
	it("is nothing when nothing did, and none of another table's rows", () => {
		const board = tasks()
		const since = mark(board)
		assert.deepStrictEqual(board.tables.rowsMoved("t1", since), {
			_tag: "Moved",
			mark: since,
			rows: [],
			gone: [],
			total: null,
		})
		board.tables.addRow({ id: "other", table: "t2", cells: {} }, ada(50), "other")
		const after = board.tables.rowsMoved("t1", since)
		assert.deepStrictEqual(after, {
			_tag: "Moved",
			mark: mark(board),
			rows: [],
			gone: [],
			total: null,
		})
	})

	it("is the rows edited, added, archived and brought back, each as it stands now", () => {
		const board = tasks()
		const since = mark(board)
		board.tables.setCells("r1", { name: "Row 1" }, { name: "Edited" }, ada(50), "e1")
		const edited = board.tables.rowsMoved("t1", since)
		assert(edited._tag === "Moved")
		const r1 = board.tables.row("r1")
		assert(r1 !== undefined)
		assert.deepStrictEqual(edited.rows, [r1])
		// as many rows as before: nothing is counted
		assert.strictEqual(edited.total, null)

		board.tables.addRow({ id: "r9", table: "t1", cells: { name: "New" } }, ada(51), "r9")
		board.tables.editRow("r2", "archived", false, true, ada(52), "a2")
		const moved = board.tables.rowsMoved("t1", since)
		assert(moved._tag === "Moved")
		assert.deepStrictEqual(moved.rows.map((row) => row.id).toSorted(), ["r1", "r9"])
		assert.deepStrictEqual(moved.gone, ["r2"])
		assert.strictEqual(moved.total, 5)

		board.tables.editRow("r2", "archived", true, false, ada(53), "b2")
		const back = board.tables.rowsMoved("t1", moved.mark)
		assert(back._tag === "Moved")
		assert.deepStrictEqual(
			back.rows.map((row) => row.id),
			["r2"],
		)
		assert.strictEqual(back.total, 6)
	})

	it("is a row whose linked record was renamed: the row shows its title", () => {
		const board = tasks()
		board.issues.file({ id: "i1", title: "Before" }, ada(20), "i1")
		board.issues.file({ id: "i2", title: "Another" }, ada(21), "i2")
		for (const n of [1, 2]) {
			board.tables.addRow(
				{ id: `l${n}`, table: "t2", cells: { about: { type: "issue", id: `i${n}` } } },
				ada(30 + n),
				`l${n}`,
			)
		}
		const since = mark(board)
		board.issues.edit("i1", "title", "Before", "After", ada(60), "e")
		const moved = board.tables.rowsMoved("t2", since)
		assert(moved._tag === "Moved")
		assert.deepStrictEqual(
			moved.rows.map((row) => [row.id, row.links[0]?.title]),
			[["l1", "After"]],
		)
	})

	it("is the whole table when its columns changed, much did, or the mark is of another history", () => {
		const board = tasks()
		const since = mark(board)
		assert.deepStrictEqual(board.tables.rowsMoved("t1", since + 1), { _tag: "Whole" })
		board.tables.addField("t1", { id: "size", name: "Size", kind: "text" }, ada(50), "f3")
		assert.deepStrictEqual(board.tables.rowsMoved("t1", since), { _tag: "Whole" })
		const later = mark(board)
		for (let n = 0; n <= LINES_LOOKED_AT; n++) {
			board.tables.addRow({ id: `m${n}`, table: "t2", cells: {} }, ada(100 + n), `m${n}`)
		}
		assert.deepStrictEqual(board.tables.rowsMoved("t1", later), { _tag: "Whole" })
	})
})
