import { assert, describe, it } from "vitest"
import {
	chosenBlocks,
	deleteBlocks,
	dropBeside,
	dropDepths,
	duplicateBlocks,
	indentBlocks,
	moveBlocks,
	moveBlocksTo,
	setTypes,
	withChildren,
} from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"

// Whole blocks can be chosen apart from each other, one added at a time. What is done to them is
// done to them and what is nested under them, and never to a block between two of them: deleting the
// first and the third once deleted the second too.

/** A page from its ids, each dot in front a level deeper. */
const page = (text: string): ReadonlyArray<Block> =>
	text.split(" ").map((word) => {
		const id = word.replaceAll(".", "")
		const indent = word.length - id.length
		return {
			id,
			type: "paragraph",
			content: [{ text: id }],
			...(indent === 0 ? {} : { indent }),
		}
	})
const shape = (blocks: ReadonlyArray<Block>) =>
	blocks.map((block) => `${".".repeat(block.indent ?? 0)}${block.id}`).join(" ")

describe("blocks chosen apart from each other", () => {
	const doc = page("a .a1 b c .c1 d")

	it("are themselves and what is nested under them, not the ones between", () => {
		assert.strictEqual(withChildren(doc, ["c", "a"]).join(" "), "a a1 c c1")
		assert.strictEqual(shape(chosenBlocks(doc, ["a", "c"])), "a .a1 c .c1")
		assert.deepStrictEqual(chosenBlocks(doc, ["gone"]), [])
	})

	it("are deleted, and the ones between stay", () => {
		assert.strictEqual(shape(deleteBlocks(doc, ["a", "c"])), "b d")
		assert.strictEqual(shape(deleteBlocks(doc, ["a1", "d"])), "a b c .c1")
	})

	it("are each copied where they are", () => {
		let made = 0
		const { blocks, ids } = duplicateBlocks(doc, ["a", "c1"], () => `n${++made}`)
		assert.strictEqual(shape(blocks), "a .a1 n1 .n2 b c .c1 .n3 d")
		assert.deepStrictEqual(ids, ["n1", "n2", "n3"])
	})

	it("are dragged together, side by side, past the ones between", () => {
		assert.strictEqual(shape(moveBlocksTo(doc, ["a", "c"], null)), "b d a .a1 c .c1")
		assert.strictEqual(shape(moveBlocksTo(doc, ["b", "d"], "a")), "b d a .a1 c .c1")
		assert.strictEqual(shape(moveBlocksTo(doc, ["a", "d"], "c")), "b a .a1 d c .c1")
		// dropped on the place one of them leaves, the others come to it
		assert.strictEqual(shape(moveBlocksTo(doc, ["a", "c"], "c")), "b a .a1 c .c1 d")
		// one from deeper lands beside the first, not under it
		assert.strictEqual(shape(moveBlocksTo(doc, ["b", "c1"], null)), "a .a1 c d b c1")
		assert.strictEqual(
			shape(moveBlocksTo(doc, ["b", "d"], "a1", undefined, 1)),
			"a .b .d .a1 c .c1",
		)
		assert.deepStrictEqual(dropDepths(doc, ["b", "d"], "a1"), { min: 0, max: 1 })
	})

	it("are dragged beside another as one column", () => {
		const beside = dropBeside(page("a b c d"), ["a", "c"], "d", "right")
		assert.deepStrictEqual(
			beside.map((block) => [block.id, block.column]),
			[
				["b", undefined],
				["d", 0],
				["a", 1],
				["c", 1],
			],
		)
	})

	it("move up and down together", () => {
		const flat = page("a b c d e")
		assert.strictEqual(shape(moveBlocks(flat, ["b", "d"], -1)), "b d a c e")
		assert.strictEqual(shape(moveBlocks(flat, ["b", "d"], 1)), "a c e b d")
		assert.strictEqual(moveBlocks(flat, ["a", "c"], -1), flat)
		assert.strictEqual(moveBlocks(flat, ["c", "e"], 1), flat)
	})

	it("nest and turn into another kind alone", () => {
		assert.strictEqual(
			shape(indentBlocks(doc, withChildren(doc, ["b", "d"]), 1)),
			"a .a1 .b c .c1 .d",
		)
		assert.deepStrictEqual(
			setTypes(doc, ["a", "c"], "todo").map((block) => block.type),
			["todo", "paragraph", "paragraph", "todo", "paragraph", "paragraph"],
		)
	})
})

describe("blocks chosen next to each other", () => {
	const doc = page("a .a1 b c .c1 d")

	it("move as they did: together, keeping how they nest", () => {
		assert.strictEqual(shape(moveBlocksTo(doc, ["a", "b"], null)), "c .c1 d a .a1 b")
		assert.strictEqual(shape(moveBlocksTo(doc, ["a1", "b"], null)), "a c .c1 d .a1 b")
		assert.strictEqual(moveBlocksTo(doc, ["a", "b"], "a"), doc)
		assert.strictEqual(moveBlocksTo(doc, ["a", "b"], "b"), doc)
		assert.strictEqual(moveBlocksTo(doc, ["a", "b"], "c"), doc)
		assert.strictEqual(shape(moveBlocks(doc, ["b"], -1)), "b a .a1 c .c1 d")
		assert.strictEqual(shape(moveBlocks(doc, ["b"], 1)), "a .a1 c .c1 b d")
	})
})
