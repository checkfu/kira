import type { Block, Range } from "./ui/uicontext/components/Blocks.ts"
import { plainText } from "./ui/uicontext/components/Blocks.ts"

// A comment in a doc is about the words it quotes. A doc's body is kept as markdown, so a block
// has no name that lasts across a save: the words are found again in the text each time, with
// the block's place when the comment was made as a hint between two blocks that say the same.

/** The spot a comment was made on: the words quoted, and which block they were in then. */
export interface Spot {
	readonly quote: string
	readonly at: number
	/** the block's item on the board, when the comment was made on a page that knew it */
	readonly item?: string | undefined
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

/** Where a comment is in the doc now. */
export type Found =
	/** its words, where they are */
	| { readonly _tag: "Words"; readonly range: Range; readonly index: number }
	/** its block, which no longer says those words */
	| { readonly _tag: "Block"; readonly block: string; readonly index: number }
	/** neither: "moved or gone" */
	| { readonly _tag: "Gone" }

const wordsIn = (block: Block, index: number, quote: string): Found | undefined => {
	const offset = plainText(block.content).indexOf(quote)
	return offset < 0
		? undefined
		: {
				_tag: "Words",
				index,
				range: {
					anchor: { block: block.id, offset },
					focus: { block: block.id, offset: offset + quote.length },
				},
			}
}

/**
 * Where a comment is now, given which item each block belongs to. Its own block first, if that
 * still says the words: two blocks may say the same, and the comment is on one of them. Then
 * the words wherever they are (a comment from before blocks had names, or words that were
 * moved to another block), nearest to where they were. Then its block without the words.
 */
export const foundOf = (
	blocks: ReadonlyArray<Block>,
	owners: Readonly<Record<string, string>>,
	spot: Spot,
): Found => {
	const own =
		spot.item === undefined ? -1 : blocks.findIndex((block) => owners[block.id] === spot.item)
	const mine = blocks[own]
	const inOwn = mine === undefined ? undefined : wordsIn(mine, own, spot.quote)
	if (inOwn !== undefined) {
		return inOwn
	}
	const range = placeOf(blocks, spot)
	if (range !== undefined) {
		return {
			_tag: "Words",
			range,
			index: blocks.findIndex((block) => block.id === range.anchor.block),
		}
	}
	return mine === undefined ? { _tag: "Gone" } : { _tag: "Block", block: mine.id, index: own }
}

/** Open threads in the order their places come in the doc, those moved or gone last. */
export const byPlace = <A>(
	threads: ReadonlyArray<A>,
	found: (thread: A) => Found,
): ReadonlyArray<A> =>
	threads
		.map((thread, at) => {
			const where = found(thread)
			return { thread, at, index: where._tag === "Gone" ? Infinity : where.index }
		})
		.toSorted((a, b) => a.index - b.index || a.at - b.at)
		.map((each) => each.thread)
