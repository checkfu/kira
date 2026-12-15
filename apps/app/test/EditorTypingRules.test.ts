import { assert, describe, it } from "vitest"
import { codeLanguages } from "../src/ui/uicontext/components/EditorBlocks.ts"
import {
	blockShortcut,
	fenceLanguage,
	indentBlocks,
	indentCode,
	inlineShortcut,
	numbering,
	plainText,
	withChildren,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, BlockType } from "../src/ui/uicontext/components/Blocks.ts"

// What a person writing fast types without looking: each of these once surprised them.

const block = (id: string, type: BlockType, words = "", indent = 0): Block => ({
	id,
	type,
	content: words === "" ? [] : [{ text: words }],
	...(indent === 0 ? {} : { indent }),
})
const at = (id: string, offset: number) => ({ block: id, offset })
const span = (id: string, from: number, to: number) => ({ anchor: at(id, from), focus: at(id, to) })

describe("Shift+Tab", () => {
	const list = [
		block("a", "bulleted", "a"),
		block("b", "bulleted", "b"),
		block("c", "bulleted", "c", 1),
	]

	it("leaves an item that is out as far as it goes, and what is nested in it", () => {
		assert.deepStrictEqual(indentBlocks(list, withChildren(list, ["b"]), -1), list)
	})

	it("takes a nested item out", () => {
		assert.deepStrictEqual(
			indentBlocks(list, ["c"], -1).map((b) => b.indent ?? 0),
			[0, 0, 0],
		)
	})
})

describe("Tab in code", () => {
	const code = [block("c", "code", "one\n  two\nthree")]
	const words = (blocks: ReadonlyArray<Block>) => plainText(blocks[0]?.content ?? [])

	it("moves every line chosen in, and types over none of them", () => {
		const moved = indentCode(code, "c", span("c", 1, 8), 1)
		assert.strictEqual(words(moved.blocks), "  one\n    two\nthree")
		assert.deepStrictEqual(moved.range, span("c", 3, 12))
	})

	it("with Shift moves the caret's line out, as far as it goes", () => {
		const moved = indentCode(code, "c", span("c", 7, 7), -1)
		assert.strictEqual(words(moved.blocks), "one\ntwo\nthree")
		assert.deepStrictEqual(moved.range, span("c", 5, 5))
		assert.strictEqual(
			words(indentCode(moved.blocks, "c", moved.range, -1).blocks),
			"one\ntwo\nthree",
		)
	})
})

describe("a fence with its language", () => {
	const enter = (words: string) =>
		fenceLanguage([block("c", "code", words)], span("c", words.length, words.length), codeLanguages)

	it("is what the code is written in, not its first line", () => {
		assert.deepStrictEqual(enter("js")?.blocks, [{ ...block("c", "code"), language: "js" }])
		assert.strictEqual(enter("TypeScript")?.blocks[0]?.language, "ts")
	})

	it("leaves any other words as code", () => {
		assert.isNull(enter("hello"))
		assert.isNull(enter(""))
	})
})

describe("a sign typed at the start of a line", () => {
	const typed = (blocks: ReadonlyArray<Block>, id: string, sign: string) =>
		blockShortcut(blocks, at(id, sign.length))?.blocks.find((b) => b.id === id)

	it("begins a list at the number typed", () => {
		const made = typed([block("a", "paragraph", "3. ")], "a", "3. ")
		assert.strictEqual(made?.type, "numbered")
		assert.strictEqual(numbering([made ?? block("a", "paragraph")]).get("a"), 3)
	})

	it("says no number of its own where the list counts to it anyway", () => {
		const made = typed([block("a", "numbered", "one"), block("b", "paragraph", "2. ")], "b", "2. ")
		assert.strictEqual(made?.type, "numbered")
		assert.isUndefined(made?.start)
	})

	it("turns a heading into another kind", () => {
		assert.strictEqual(typed([block("a", "heading1", "## Plan")], "a", "## ")?.type, "heading2")
		assert.strictEqual(typed([block("a", "heading1", "- Plan")], "a", "- ")?.type, "bulleted")
	})

	it("leaves a year and a sum as words", () => {
		assert.isUndefined(typed([block("a", "paragraph", "2026. ")], "a", "2026. "))
		assert.isNull(inlineShortcut([block("a", "paragraph", "2*3*")], at("a", 4)))
	})
})
