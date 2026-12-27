import { assert, describe, it } from "vitest"
import { forField, forFile, indented } from "../src/CodeFileText.ts"

describe("a file's text in a field", () => {
	it("comes back to the file with the line ends it had, or is not taken", () => {
		for (const text of ["", "a\nb\n", "a\r\nb\r\n", "\uFEFFa\r\nb"]) {
			const field = forField(text)
			assert.isFalse(field?.text.includes("\r") ?? true)
			assert.strictEqual(field === null ? null : forFile(field), text)
		}
		for (const mixed of ["a\r\nb\n", "a\rb", "a\r\r\n"]) {
			assert.isNull(forField(mixed))
		}
	})

	it("keeps the first empty line selected when indenting the whole file", () => {
		assert.deepStrictEqual(indented("\n  second\n", 0, 10, false), {
			text: "\n    second\n",
			start: 0,
			end: 12,
		})
	})

	it("is indented as the rest of it is, at the caret or a line at a time, and back out", () => {
		assert.deepStrictEqual(indented("a\n\tb", 0, 0, false), { text: "\ta\n\tb", start: 1, end: 1 })
		assert.deepStrictEqual(indented("a\n  b\n    c", 1, 1, false), {
			text: "a  \n  b\n    c",
			start: 3,
			end: 3,
		})
		// the line after a selection that ends at its start stays
		const text = "\tx\na\n\nb\nc"
		const moved = indented(text, 4, 8, false)
		assert.deepStrictEqual(moved, { text: "\tx\n\ta\n\n\tb\nc", start: 5, end: 10 })
		assert.strictEqual(indented(moved.text, moved.start, moved.end, true).text, text)
		assert.deepStrictEqual(indented("a", 0, 0, true), { text: "a", start: 0, end: 0 })
	})
})
