import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A doc on a row of a table: read with its row, found by its words, in no list, and gone with it.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

const withRow = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.tables.create({ id: "t", title: "Tasks" }, ada(2), "k1")
	board.tables.addField("t", { id: "name", name: "Name", kind: "text" }, ada(3), "k2")
	board.tables.addRow({ id: "r", table: "t", cells: { name: "One" } }, ada(4), "k3")
	board.docs.create({ id: "d", title: "Notes", text: "quince", home: "row:r" }, ada(5), "k4")
	board.docs.create({ id: "e", title: "More", home: "doc:d" }, ada(6), "k5")
	return board
}

describe("a doc on a row", () => {
	it("keeps row docs out of active exports and refuses new ones while the table's doc is archived", () => {
		const { docs, tables } = withRow()
		docs.create({ id: "folder", title: "Archive" }, ada(7), "folder")
		tables.create({ id: "nested", title: "Leads", doc: "folder" }, ada(8), "nested")
		tables.addField("nested", { id: "name", name: "Name", kind: "text" }, ada(9), "column")
		tables.addRow({ id: "lead", table: "nested", cells: { name: "One" } }, ada(10), "lead")
		docs.create({ id: "note", title: "Review", home: "row:lead" }, ada(11), "note")
		const listed = () => docs.onRows().map(({ doc }) => doc.id)
		assert.deepStrictEqual(listed(), ["d", "e", "note"])
		docs.edit("folder", "archived", false, true, ada(12), "away")
		const add = () => docs.create({ id: "late", title: "Late", home: "row:lead" }, ada(13), "late")
		assert.throws(add, "There's no such row.")
		assert.deepStrictEqual(listed(), ["d", "e"])
		docs.edit("folder", "archived", true, false, ada(14), "back")
		add()
		assert.deepStrictEqual(listed(), ["d", "e", "note", "late"])
	})

	it("is listed for its row alone, with the docs under it, and found by its words", () => {
		const { docs } = withRow()
		assert.deepStrictEqual(docs.list({}), [])
		assert.deepStrictEqual(
			docs.list({ row: "r" }).map((doc) => doc.id),
			["d", "e"],
		)
		assert.deepStrictEqual(
			docs.list({ text: "quince" }).map((doc) => doc.id),
			["d"],
		)
		assert.deepStrictEqual([docs.rowOver("d"), docs.rowOver("e")], ["r", "r"])
	})

	it("is among the docs on rows, with its table, until it or its row is put away", () => {
		const { docs, tables } = withRow()
		const onRows = () => docs.onRows().map(({ table, doc }) => [table, doc.id])
		assert.deepStrictEqual(onRows(), [
			["t", "d"],
			["t", "e"],
		])
		docs.edit("e", "archived", false, true, ada(10), "k6")
		assert.deepStrictEqual(onRows(), [["t", "d"]])
		tables.editRow("r", "archived", false, true, ada(11), "k7")
		assert.deepStrictEqual(onRows(), [])
	})

	it("goes on no row that is gone or put away", () => {
		const { docs, tables } = withRow()
		const put = (id: string, home: string) => () =>
			docs.create({ id, title: "Late", home }, ada(10), `k-${id}`)
		assert.throws(put("x", "row:none"), "There's no such row.")
		tables.editRow("r", "archived", false, true, ada(11), "k6")
		assert.throws(put("y", "row:r"), "There's no such row.")
	})

	it("is erased with the table its row is in", () => {
		const board = withRow()
		board.tables.edit("t", "archived", false, true, ada(12), "k7")
		board.records.purge("table", "t", ada(13), "k8")
		assert.deepStrictEqual([board.docs.get("d"), board.docs.get("e")], [undefined, undefined])
	})
})
