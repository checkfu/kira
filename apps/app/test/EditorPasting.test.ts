import { assert, describe, it } from "vitest"
import {
	blocksIn,
	deleteRange,
	fromHtml,
	fromText,
	plainText,
	replaceRange,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block, BlockType, HtmlNodeLike } from "../src/ui/uicontext/components/Blocks.ts"

// What is pasted lands where a person expects it: lines stay lines, a list keeps its depth, and
// what was cut goes back as it was.

const block = (id: string, type: BlockType, words: string): Block => ({
	id,
	type,
	content: [{ text: words }],
})
const at = (id: string, offset: number) => ({ block: id, offset })
const caret = (id: string, offset: number) => ({ anchor: at(id, offset), focus: at(id, offset) })
const shape = (blocks: ReadonlyArray<Block>) =>
	blocks.map((b) => `${".".repeat(b.indent ?? 0)}${b.type}: ${plainText(b.content)}`)

const text = (words: string): HtmlNodeLike => ({
	nodeType: 3,
	nodeName: "#text",
	textContent: words,
	childNodes: [],
})
const el = (name: string, ...childNodes: ReadonlyArray<HtmlNodeLike>): HtmlNodeLike => ({
	nodeType: 1,
	nodeName: name,
	textContent: childNodes.map((child) => child.textContent ?? "").join(""),
	childNodes,
})

describe("a list pasted from another app", () => {
	it("keeps its depth when the nested list is written beside its item", () => {
		const page = el(
			"BODY",
			el("UL", el("LI", el("P", text("one"))), el("UL", el("LI", el("P", text("two"))))),
		)
		assert.deepStrictEqual(shape(fromHtml(page)), ["bulleted: one", ".bulleted: two"])
	})

	it("keeps an item's paragraphs apart", () => {
		const page = el("BODY", el("UL", el("LI", el("P", text("one")), el("P", text("two")))))
		assert.deepStrictEqual(shape(fromHtml(page)), ["bulleted: one\ntwo"])
	})
})

describe("plain lines pasted in a list", () => {
	it("are items of it", () => {
		const list = [block("a", "todo", "milk"), block("b", "todo", "eggs")]
		const pasted = replaceRange(list, caret("a", 4), fromText(" and\nbread\n\nbutter"))
		assert.deepStrictEqual(shape(pasted.blocks), [
			"todo: milk and",
			"todo: bread",
			"todo: butter",
			"todo: eggs",
		])
	})
})

describe("part of some blocks, cut", () => {
	it("goes back where it was, the words after the cut on their own line again", () => {
		const doc = [
			block("a", "paragraph", "First line"),
			block("b", "heading1", "Head"),
			block("c", "bulleted", "bull two"),
		]
		const range = { anchor: at("a", 5), focus: at("c", 4) }
		const cut = deleteRange(doc, range)
		assert.deepStrictEqual(shape(cut.blocks), ["paragraph: First two"])
		const back = replaceRange(
			cut.blocks,
			{ anchor: cut.caret, focus: cut.caret },
			blocksIn(doc, range),
			undefined,
			true,
		)
		assert.deepStrictEqual(shape(back.blocks), shape(doc))
		assert.strictEqual(back.caret.offset, 4)
	})
})
