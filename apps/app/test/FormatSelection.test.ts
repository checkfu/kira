import { assert, describe, it } from "vitest"
import { formatSelection } from "../src/ui/uicontext/components/FormatBar.ts"

// KIR-666. What the formatting bar does to the words selected in a message box: wraps them in the
// Markdown a message draws, takes it off again when it is already there, and leaves them selected.

const on = (
	text: string,
	from: number,
	to: number,
	kind: Parameters<typeof formatSelection>[3],
) => {
	const next = formatSelection(text, from, to, kind)
	return [next.text, next.text.slice(next.from, next.to)]
}

describe("formatSelection", () => {
	it("wraps the selection, and leaves it selected inside", () => {
		assert.deepStrictEqual(on("make it loud", 8, 12, "bold"), ["make it **loud**", "loud"])
		assert.deepStrictEqual(on("make it loud", 8, 12, "italic"), ["make it _loud_", "loud"])
		assert.deepStrictEqual(on("make it loud", 8, 12, "strike"), ["make it ~~loud~~", "loud"])
		assert.deepStrictEqual(on("make it loud", 8, 12, "code"), ["make it `loud`", "loud"])
	})

	it("takes the marks off a selection that has them just outside it", () => {
		assert.deepStrictEqual(on("make it **loud**", 10, 14, "bold"), ["make it loud", "loud"])
	})

	it("takes the marks off a selection that includes them", () => {
		assert.deepStrictEqual(on("make it **loud**", 8, 16, "bold"), ["make it loud", "loud"])
	})

	it("with nothing selected, puts the marks down with the caret between", () => {
		const next = formatSelection("go ", 3, 3, "bold")
		assert.deepStrictEqual([next.text, next.from, next.to], ["go ****", 5, 5])
	})

	it("makes a link of the selection, with the address selected to type over", () => {
		assert.deepStrictEqual(on("see docs", 4, 8, "link"), ["see [docs](url)", "url"])
		assert.deepStrictEqual(on("see ", 4, 4, "link"), ["see [link](url)", "url"])
	})

	it("makes a list of every line the selection touches, and takes it away again", () => {
		const made = formatSelection("one\ntwo\nthree", 2, 6, "list")
		assert.strictEqual(made.text, "- one\n- two\nthree")
		assert.strictEqual(made.text.slice(made.from, made.to), "- one\n- two")
		const undone = formatSelection(made.text, made.from, made.to, "list")
		assert.strictEqual(undone.text, "one\ntwo\nthree")
		assert.strictEqual(undone.text.slice(undone.from, undone.to), "one\ntwo")
	})
})
