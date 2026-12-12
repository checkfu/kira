import type { Block, Range } from "./ui/uicontext/components/Blocks.ts"
import { plainText } from "./ui/uicontext/components/Blocks.ts"

// A comment in a doc is about the words it quotes. A doc's body is kept as markdown, so a block
// has no name that lasts across a save: the words are found again in the text each time, with
// the block's place when the comment was made as a hint between two blocks that say the same.

/** The spot a comment was made on: the words quoted, and which block they were in then. */
export interface Spot {
	readonly quote: string
	readonly at: number
}

/** The most words a comment quotes. */
export const QUOTE_LIMIT = 500

/**
 * The spot of a selection: the words selected inside one block, or the start of them when the
 * selection is long or spans blocks. Nothing when no words are selected.
 */
export const spotOf = (blocks: ReadonlyArray<Block>, range: Range): Spot | undefined => {
	const at = blocks.findIndex((block) => block.id === range.anchor.block)
	const end = blocks.findIndex((block) => block.id === range.focus.block)
	if (at < 0 || end < 0) {
		return undefined
	}
	const [first, from, to] =
		at < end || (at === end && range.anchor.offset <= range.focus.offset)
			? [at, range.anchor.offset, at === end ? range.focus.offset : Infinity]
			: [end, range.focus.offset, at === end ? range.anchor.offset : Infinity]
	const quote = plainText(blocks[first]?.content ?? [])
		.slice(from, to)
		.slice(0, QUOTE_LIMIT)
	return quote.trim() === "" ? undefined : { quote, at: first }
}

/**
 * Where a comment's words are now: the range in the block nearest to where they were, or
 * nothing when no block says them any more ("moved or gone").
 */
export const placeOf = (blocks: ReadonlyArray<Block>, spot: Spot): Range | undefined => {
	const found = blocks
		.flatMap((block, index) => {
			const offset = plainText(block.content).indexOf(spot.quote)
			return offset < 0 ? [] : [{ block, index, offset }]
		})
		.toSorted((a, b) => Math.abs(a.index - spot.at) - Math.abs(b.index - spot.at))[0]
	return found === undefined
		? undefined
		: {
				anchor: { block: found.block.id, offset: found.offset },
				focus: { block: found.block.id, offset: found.offset + spot.quote.length },
			}
}
