import { assert, describe, it } from "vitest"
import { writeOf } from "../src/table/Cells.ts"

// Words typed into a cell whose row or column went (archived, filtered away, retired by someone
// else) were refused with no words: "That cell is gone." and nothing to read or type again.

describe("a write to a cell that is gone", () => {
	it("is refused with the words that were typed", () => {
		const write = writeOf({
			table: undefined,
			row: undefined,
			key: "f_name",
			value: "A long note",
			before: null,
			prefix: "KIR",
		})
		assert.strictEqual(write._tag, "Refused")
		assert.strictEqual(
			write._tag === "Refused" ? write.reason : "",
			"That cell is gone. Yours was: A long note",
		)
	})

	it("says only that when nothing was typed", () => {
		const write = writeOf({
			table: undefined,
			row: undefined,
			key: "f_name",
			value: null,
			before: null,
			prefix: "KIR",
		})
		assert.strictEqual(write._tag === "Refused" ? write.reason : "", "That cell is gone.")
	})
})
