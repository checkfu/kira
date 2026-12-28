import { assert, describe, it } from "vitest"
import { findIn, steppedTo } from "../src/doc/Find.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// What the find bar of a doc finds: each place a text block holds the words asked, in the
// offsets the editor counts (a mention is one), and how Enter and Shift+Enter move between them.

const para = (id: string, ...text: ReadonlyArray<string>): Block => ({
	id,
	type: "paragraph",
	content: text.map((each) => ({ text: each })),
})

describe("finding words in a doc", () => {
	it("is each place a block holds them, in the order of the page, whatever the case", () => {
		const blocks = [
			para("a", "The Plan and the plan"),
			para("b", "No such thing"),
			para("c", "PLAN"),
		]
		assert.deepStrictEqual(findIn(blocks, "plan"), [
			{ block: "a", from: 4, to: 8 },
			{ block: "a", from: 17, to: 21 },
			{ block: "c", from: 0, to: 4 },
		])
	})

	it("marks the original letters when a capital expands in lowercase", () => {
		const blocks = [para("a", "İstanbul plan! ΚΟΣΜΟΣ İplan")]
		assert.deepStrictEqual(findIn(blocks, "plan"), [
			{ block: "a", from: 9, to: 13 },
			{ block: "a", from: 23, to: 27 },
		])
		assert.deepStrictEqual(findIn(blocks, "ΚΟΣ"), [{ block: "a", from: 15, to: 18 }])
		assert.deepStrictEqual(findIn(blocks, "İ"), [
			{ block: "a", from: 0, to: 1 },
			{ block: "a", from: 22, to: 23 },
		])
		assert.deepStrictEqual(findIn(blocks, "i"), [
			{ block: "a", from: 0, to: 1 },
			{ block: "a", from: 22, to: 23 },
		])
	})

	it("reads a block across its marks, and counts a mention as one place in the line", () => {
		const blocks: ReadonlyArray<Block> = [
			{
				id: "a",
				type: "paragraph",
				content: [
					{ text: "see " },
					{ text: "Bea", mention: { kind: "person", id: "bea@example.com", label: "Bea" } },
					{ text: " and the pl", marks: ["bold"] },
					{ text: "an", marks: ["italic"] },
				],
			},
		]
		// the mention is one character, so "plan" starts at 14
		assert.deepStrictEqual(findIn(blocks, "plan"), [{ block: "a", from: 14, to: 18 }])
		assert.deepStrictEqual(findIn(blocks, "bea"), [])
	})

	it("is nothing for no words, and does not overlap itself", () => {
		const blocks = [para("a", "aaaa")]
		assert.deepStrictEqual(findIn(blocks, ""), [])
		assert.deepStrictEqual(findIn(blocks, "aa"), [
			{ block: "a", from: 0, to: 2 },
			{ block: "a", from: 2, to: 4 },
		])
		// a pattern is not one: the words are read as written
		assert.deepStrictEqual(findIn([para("a", "a.c abc")], "a.c"), [{ block: "a", from: 0, to: 3 }])
	})

	it("passes over what holds no text: a divider, a picture", () => {
		const blocks: ReadonlyArray<Block> = [
			{ id: "d", type: "divider", content: [] },
			para("a", "plan"),
		]
		assert.deepStrictEqual(findIn(blocks, "plan"), [{ block: "a", from: 0, to: 4 }])
	})
})

describe("stepping between what was found", () => {
	it("goes on and back, round the ends", () => {
		assert.strictEqual(steppedTo(3, 0, false), 1)
		assert.strictEqual(steppedTo(3, 2, false), 0)
		assert.strictEqual(steppedTo(3, 0, true), 2)
		assert.strictEqual(steppedTo(3, 1, true), 0)
		assert.strictEqual(steppedTo(0, 0, false), 0)
	})
})
