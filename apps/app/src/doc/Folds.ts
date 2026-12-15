import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"
import { folds } from "../ui/uicontext/components/Blocks.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"
import type { Owners } from "./Items.ts"

// Which toggles of a doc this person has folded, kept by this browser: how someone reads a doc is
// theirs, so it is never in the doc's text and nobody else's page folds. A toggle is kept by its
// item on the board, the one name of it that lasts across a reload. With nothing kept every toggle
// is open.

/** How many docs' folds are kept: the ones folded in last. */
const KEPT = 100

const Folds = Schema.Array(
	Schema.Struct({ doc: Schema.String, items: Schema.Array(Schema.String) }),
)
export type Folds = typeof Folds.Type
const FOLDED: KeptValue<Folds, Folds> = {
	key: "docs-folded",
	where: "browser",
	as: Schema.fromJsonString(Folds),
	otherwise: [],
}

/** What is kept once these items of `doc` are folded: it first, and gone when none are. */
export const withFolds = (before: Folds, doc: string, items: ReadonlyArray<string>): Folds =>
	[
		...(items.length === 0 ? [] : [{ doc, items }]),
		...before.filter((each) => each.doc !== doc),
	].slice(0, KEPT)

/** Reads the items of a doc this person left folded. */
export const ReadFolds = Mount.make("DocFolds.Read", { args: { id: Schema.String } }, (_, { id }) =>
	Effect.service(Kept).pipe(
		Effect.flatMap((store) => store.read(FOLDED)),
		Effect.map((folded) => folded.find((each) => each.doc === id)?.items ?? []),
	),
)

/** Keeps the items folded now. */
export class KeepFolds extends AppCommand.Service<KeepFolds>()("doc/KeepFolds", {
	args: { id: Schema.String, items: Schema.Array(Schema.String) },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ id, items }) =>
					Effect.flatMap(store.read(FOLDED), (folded) =>
						store.keep(FOLDED, withFolds(folded, id, items)),
					),
		),
	)
}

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
