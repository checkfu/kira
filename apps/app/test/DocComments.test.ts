import { assert, describe, it } from "vitest"
import { byPlace, foundOf, placeOf, QUOTE_LIMIT, spotOf } from "../src/DocComments.ts"
import { fromMarkdown } from "../src/ui/uicontext/components/Blocks.ts"

const blocks = fromMarkdown("Ship the list first.\n\nThen the board.\n\nShip the list first.")
const id = (index: number) => blocks[index]?.id ?? ""

describe("a comment's spot in a doc", () => {
	it("is the words selected in one block, in either direction", () => {
		const forward = { anchor: { block: id(1), offset: 5 }, focus: { block: id(1), offset: 14 } }
		assert.deepStrictEqual(spotOf(blocks, forward), { quote: "the board", at: 1 })
		const backward = { anchor: forward.focus, focus: forward.anchor }
		assert.deepStrictEqual(spotOf(blocks, backward), { quote: "the board", at: 1 })
	})

	it("keeps the first block's part of a selection across blocks, and nothing for no words", () => {
		const across = { anchor: { block: id(0), offset: 5 }, focus: { block: id(1), offset: 4 } }
		assert.deepStrictEqual(spotOf(blocks, across), { quote: "the list first.", at: 0 })
		const empty = { anchor: { block: id(0), offset: 4 }, focus: { block: id(0), offset: 4 } }
		assert.isUndefined(spotOf(blocks, empty))
		const long = fromMarkdown("x".repeat(QUOTE_LIMIT + 50))
		const all = {
			anchor: { block: long[0]?.id ?? "", offset: 0 },
			focus: { block: long[0]?.id ?? "", offset: QUOTE_LIMIT + 50 },
		}
		assert.strictEqual(spotOf(long, all)?.quote.length, QUOTE_LIMIT)
	})

	it("finds the words again after a save renamed every block", () => {
		// the same text read again: new block ids, as after a save and a reload
		const again = fromMarkdown("Ship the list first.\n\nThen the board.\n\nShip the list first.")
		const place = placeOf(again, { quote: "the board", at: 1 })
		assert.deepStrictEqual(place, {
			anchor: { block: again[1]?.id ?? "", offset: 5 },
			focus: { block: again[1]?.id ?? "", offset: 14 },
		})
	})

	it("takes the block nearest to where the comment was made when two say the same", () => {
		assert.strictEqual(placeOf(blocks, { quote: "the list", at: 2 })?.anchor.block, id(2))
		assert.strictEqual(placeOf(blocks, { quote: "the list", at: 0 })?.anchor.block, id(0))
		// a block added above moved it down one: still the nearer of the two
		const moved = fromMarkdown(
			"New.\n\nShip the list first.\n\nThen the board.\n\nShip the list first.",
		)
		assert.strictEqual(placeOf(moved, { quote: "the list", at: 2 })?.anchor.block, moved[1]?.id)
	})

	it("says nothing when the words are gone", () => {
		assert.isUndefined(placeOf(fromMarkdown("Ship the board."), { quote: "the list", at: 0 }))
	})
})

describe("where a comment is now, when blocks have names", () => {
	// each block's item: the first and the last say the same words
	const owners = { [id(0)]: "i0", [id(1)]: "i1", [id(2)]: "i2" }

	it("is its own block when two say the same, wherever that block has moved to", () => {
		const onLast = foundOf(blocks, owners, { quote: "the list", at: 0, item: "i2" })
		assert.deepStrictEqual(onLast, {
			_tag: "Words",
			index: 2,
			range: { anchor: { block: id(2), offset: 5 }, focus: { block: id(2), offset: 13 } },
		})
	})

	it("is the words wherever they are, for a comment made before blocks had names", () => {
		const old = foundOf(blocks, owners, { quote: "the board", at: 0 })
		assert.strictEqual(old._tag, "Words")
		assert.strictEqual(old._tag === "Words" ? old.index : -1, 1)
	})

	// SEEN 2026-12-20 (KIR-1491): the first paragraph's "Alpha beta" was edited away, and its comment
	// jumped to the same words in the third paragraph, which nobody commented on
	it("stays on its own block when the words left it, though another block says them", () => {
		const edited = fromMarkdown("Alpha only.\n\nMiddle line.\n\nAlpha beta again.")
		const items = Object.fromEntries(edited.map((block, index) => [block.id, `i${index}`]))
		assert.deepStrictEqual(foundOf(edited, items, { quote: "Alpha beta", at: 0, item: "i0" }), {
			_tag: "Block",
			block: edited[0]?.id ?? "",
			index: 0,
		})
	})

	it("is the words elsewhere only when its own block is gone", () => {
		const moved = foundOf(blocks, owners, { quote: "the board", at: 0, item: "i9" })
		assert.strictEqual(moved._tag === "Words" ? moved.index : -1, 1)
	})

	it("is its block when the words were changed, and gone when the block is too", () => {
		assert.deepStrictEqual(foundOf(blocks, owners, { quote: "the cards", at: 1, item: "i1" }), {
			_tag: "Block",
			block: id(1),
			index: 1,
		})
		assert.deepStrictEqual(foundOf(blocks, owners, { quote: "the cards", at: 1, item: "i9" }), {
			_tag: "Gone",
		})
		assert.deepStrictEqual(foundOf(blocks, owners, { quote: "the cards", at: 1 }), { _tag: "Gone" })
	})

	it("lists threads in the order of their places, those gone last, ties as they were", () => {
		const spots = [
			{ name: "gone", spot: { quote: "nowhere", at: 0 } },
			{ name: "third", spot: { quote: "the list", at: 2, item: "i2" } },
			{ name: "second", spot: { quote: "the board", at: 1, item: "i1" } },
			{ name: "second too", spot: { quote: "Then", at: 1, item: "i1" } },
		]
		assert.deepStrictEqual(
			byPlace(spots, (each) => foundOf(blocks, owners, each.spot)).map((each) => each.name),
			["second", "second too", "third", "gone"],
		)
	})
})
