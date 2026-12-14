import { assert, describe, it } from "vitest"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { caretAtChange } from "../src/ui/uicontext/components/EditorMount.ts"

// After undo or redo, the caret is at the change. SEEN on live: Cmd+Z brought a deleted line back
// and the caret went to the top of the doc.

const line = (id: string, text: string): Block => ({ id, type: "paragraph", content: [{ text }] })
const at = (block: string, offset: number) => ({
	anchor: { block, offset },
	focus: { block, offset },
})
const ONE = line("a", "One.")
const TWO = line("b", "Two.")

describe("the caret after undo and redo", () => {
	it("stays where it was while its block is there", () => {
		assert.deepStrictEqual(
			caretAtChange([ONE, TWO], [line("a", "One more."), TWO], at("a", 4)),
			at("a", 4),
		)
	})

	it("goes to the end of a line brought back, when it was nowhere to be put", () => {
		assert.deepStrictEqual(caretAtChange([ONE], [ONE, TWO], null), at("b", 4))
	})

	it("goes to the line before one taken out again, not to the top of the page", () => {
		assert.deepStrictEqual(caretAtChange([ONE, TWO], [ONE], at("b", 2)), at("a", 4))
	})

	it("goes to the first line that differs when the caret's line went", () => {
		const three = line("c", "Three.")
		assert.deepStrictEqual(
			caretAtChange([ONE, TWO, three], [ONE, line("d", "New."), three], at("b", 1)),
			at("d", 4),
		)
	})

	it("is left alone when nothing changed", () => {
		assert.strictEqual(caretAtChange([ONE], [ONE], null), null)
	})
})
