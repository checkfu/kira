import { assert, describe, it } from "vitest"
import { rangeAcross } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// Someone else's words arrive in the line one is typing in: the caret stays by the letters it was by.

const line = (words: string): ReadonlyArray<Block> => [
	{ id: "a", type: "paragraph", content: [{ text: words }] },
]
/** Where a caret shown as "|" in `before` is once the line says `after`. */
const across = (before: string, after: string) => {
	const at = { block: "a", offset: before.indexOf("|") }
	const { focus } = rangeAcross(line(before.replace("|", "")), line(after), {
		anchor: at,
		focus: at,
	})
	return `${after.slice(0, focus.offset)}|${after.slice(focus.offset)}`
}

describe("the caret in a line someone else changes", () => {
	it("moves along with words put in or taken out before it", () => {
		assert.strictEqual(across("First line|", "Then First line"), "Then First line|")
		assert.strictEqual(across("Then First li|ne", "First line"), "First li|ne")
	})

	it("stays for words changed after it, and right at it", () => {
		assert.strictEqual(across("First| line", "First line, at last"), "First| line, at last")
		assert.strictEqual(across("First line|", "First line, at last"), "First line|, at last")
	})

	it("is at the end of the words that replaced the ones around it", () => {
		assert.strictEqual(across("a wo|rd b", "a thing b"), "a thing| b")
	})
})
