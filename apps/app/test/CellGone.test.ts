import { assert, describe, it } from "vitest"
import { writeOf } from "../src/table/Cells.ts"

// Words typed into a cell whose row or column went (archived, filtered away, retired by someone
// else) were refused with no words: "That cell is gone." and nothing to read or type again.

describe("a write to a cell that is gone", () => {
	it("gives back the words that were typed", () => {
		const write = writeOf({
			table: undefined,
			row: undefined,
			key: "f_name",
			value: "A long note",
			before: null,
			prefix: "KIR",
		})
		assert.deepStrictEqual(write, {
			_tag: "Gone",
			lost: { what: "a cell", words: "A long note", reason: "Its column is gone." },
		})
	})

	it("has none to give back when nothing was typed", () => {
		const write = writeOf({
			table: undefined,
			row: undefined,
			key: "f_name",
			value: null,
			before: null,
			prefix: "KIR",
		})
		assert.strictEqual(write._tag === "Gone" ? write.lost.words : "", null)
	})
})
