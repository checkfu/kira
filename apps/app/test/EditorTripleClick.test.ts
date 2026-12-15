import { assert, describe, it } from "vitest"
import type { Block, Range } from "../src/ui/uicontext/components/Blocks.ts"
import {
	blocksIn,
	deleteRange,
	endingInWords,
	idsIn,
} from "../src/ui/uicontext/components/Blocks.ts"

// A triple-click picks a whole line, and the browser ends that at the start of the next one. SEEN:
// what was typed over a heading picked so took the next line into the heading, and the toolbar
// called the one heading "Mixed". The line after is no part of what was picked.

const heading: Block = { id: "a", type: "heading1", content: [{ text: "A heading" }] }
const after: Block = { id: "b", type: "paragraph", content: [{ text: "The next line" }] }
const empty: Block = { id: "b", type: "paragraph", content: [] }
const rule: Block = { id: "r", type: "divider", content: [] }
const range = (from: readonly [string, number], to: readonly [string, number]): Range => ({
	anchor: { block: from[0], offset: from[1] },
	focus: { block: to[0], offset: to[1] },
})
const tripled = range(["a", 0], ["b", 0])

describe("a line picked with a triple-click", () => {
	it("ends at the end of its own words, so typing over it leaves the next line alone", () => {
		const blocks = [heading, after]
		const picked = endingInWords(blocks, tripled)
		assert.deepStrictEqual(picked, range(["a", 0], ["a", 9]))
		assert.deepStrictEqual(deleteRange(blocks, picked).blocks, [{ ...heading, content: [] }, after])
	})

	it("does so before an empty line, and past a rule between them", () => {
		assert.deepStrictEqual(endingInWords([heading, empty], tripled), range(["a", 0], ["a", 9]))
		assert.deepStrictEqual(
			endingInWords([heading, rule, after], tripled),
			range(["a", 0], ["a", 9]),
		)
	})

	it("is a caret at the line's end when all it took was the line's end (a double-click past it)", () => {
		const past = endingInWords([heading, empty], range(["a", 9], ["b", 0]))
		assert.deepStrictEqual(past, range(["a", 9], ["a", 9]))
	})

	it("keeps the way it was picked", () => {
		assert.deepStrictEqual(
			endingInWords([heading, after], range(["b", 0], ["a", 0])),
			range(["a", 9], ["a", 0]),
		)
	})

	it("changes no selection that ends in words, nor a caret", () => {
		for (const each of [
			range(["a", 2], ["b", 3]),
			range(["a", 0], ["a", 4]),
			range(["b", 0], ["b", 0]),
		]) {
			assert.strictEqual(endingInWords([heading, after], each), each)
		}
	})
})

describe("the blocks a selection is in", () => {
	it("leave out a line it only reaches the start of", () => {
		assert.deepStrictEqual(idsIn([heading, after], tripled), ["a"])
		assert.deepStrictEqual(
			blocksIn([heading, after], tripled).map((block) => block.type),
			["heading1"],
		)
	})

	it("keep an empty line it ends in: there is no more of it to reach", () => {
		assert.deepStrictEqual(idsIn([heading, empty], tripled), ["a", "b"])
	})

	it("keep both when it has words of both", () => {
		assert.deepStrictEqual(idsIn([heading, after], range(["a", 3], ["b", 1])), ["a", "b"])
	})
})
