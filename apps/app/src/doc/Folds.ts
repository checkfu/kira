import { Effect, Option, Schema } from "effect"
import { Command, Mount } from "effect/ui"
import { folds } from "../ui/uicontext/components/Blocks.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"
import type { Owners } from "./Items.ts"

// Which toggles of a doc this person has folded, kept by this browser: how someone reads a doc is
// theirs, so it is never in the doc's text and nobody else's page folds. A toggle is kept by its
// item on the board, the one name of it that lasts across a reload. A browser that refuses
// storage draws every toggle open.

const KEY = "docs-folded"

/** How many docs' folds are kept: the ones folded in last. */
const KEPT = 100

const Folds = Schema.Array(
	Schema.Struct({ doc: Schema.String, items: Schema.Array(Schema.String) }),
)
export type Folds = typeof Folds.Type
const readFolds = Schema.decodeUnknownOption(Schema.fromJsonString(Folds))

const kept = (): Folds => {
	try {
		return Option.getOrElse(readFolds(localStorage.getItem(KEY)), () => [])
	} catch {
		return []
	}
}

/** What is kept once these items of `doc` are folded: it first, and gone when none are. */
export const withFolds = (before: Folds, doc: string, items: ReadonlyArray<string>): Folds =>
	[
		...(items.length === 0 ? [] : [{ doc, items }]),
		...before.filter((each) => each.doc !== doc),
	].slice(0, KEPT)

/** Reads the items of a doc this person left folded. */
export const ReadFolds = Mount.make("DocFolds.Read", { args: { id: Schema.String } }, (_, { id }) =>
	Effect.sync(() => kept().find((each) => each.doc === id)?.items ?? []),
)

/** Keeps the items folded now. */
export const KeepFolds = Command.make(
	"doc/KeepFolds",
	{ args: { id: Schema.String, items: Schema.Array(Schema.String) } },
	({ id, items }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, JSON.stringify(withFolds(kept(), id, items)))
			} catch {
				// private browsing: they stay folded on this page
			}
		}),
)

/** The items of the toggles folded on the page. */
export const foldedIn = (blocks: ReadonlyArray<Block>, owners: Owners): ReadonlyArray<string> =>
	blocks.flatMap((block) =>
		block.collapsed === true && folds(block) ? [owners[block.id] ?? block.id] : [],
	)

/** The page's blocks with the toggles of these items folded, and no other block touched. */
export const refolded = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	items: ReadonlyArray<string>,
): ReadonlyArray<Block> =>
	items.length === 0
		? blocks
		: blocks.map((block) =>
				folds(block) && items.includes(owners[block.id] ?? block.id)
					? { ...block, collapsed: true }
					: block,
			)

/** A page's blocks as text, whatever is folded. */
const said = (blocks: ReadonlyArray<Block>): string =>
	JSON.stringify(blocks.map(({ collapsed: _, ...block }) => block))

/** Whether two readings of a page differ in nothing but what is folded: there is no text to save. */
export const onlyFolds = (was: ReadonlyArray<Block>, now: ReadonlyArray<Block>): boolean =>
	was.length === now.length && said(was) === said(now)
