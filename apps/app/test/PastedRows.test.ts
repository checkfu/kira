import type { TableField } from "@kira/board/DataTables"
import { assert, describe, it } from "vitest"
import { pastedRows } from "../src/PastedRows.ts"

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

describe("pasted rows", () => {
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

	it("go in the live fields' order without a first line of names, passing on what a kind can't read", () => {
		const pasted = pastedRows("Write\tlots\r\nShip\t3", FIELDS)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "Write", f_size: "lots" },
			{ f_name: "Ship", f_size: 3 },
		])
	})
})
