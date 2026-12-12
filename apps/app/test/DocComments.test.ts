import { assert, describe, it } from "vitest"
import { placeOf, QUOTE_LIMIT, spotOf } from "../src/DocComments.ts"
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
