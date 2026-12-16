import { Effect, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import type { Layer } from "./StageTypes.ts"
import { around } from "./Walk.ts"

// The frames folded in the list of layers: what is in one is not listed until it is opened. Kept
// in this browser for each design. A layer picked anywhere is always listed: the frames that hold
// it are opened for it, and the list scrolls to it.

/** The frames that can fold: those with layers listed in them. An instance's are its component's. */
export const foldable = (layers: ReadonlyArray<Layer>): ReadonlyArray<string> => {
	const holding = new Set(layers.flatMap((each) => (each.deleted ? [] : [each.parent])))
	return layers.flatMap((each) => (!each.deleted && holding.has(each.id) ? [each.id] : []))
}

export const foldToggled = (folded: ReadonlyArray<string>, layer: string): ReadonlyArray<string> =>
	folded.includes(layer) ? folded.filter((each) => each !== layer) : [...folded, layer]

/** Every frame folded; when all were already, every one opened again. */
export const allFolded = (
	folded: ReadonlyArray<string>,
	layers: ReadonlyArray<Layer>,
): ReadonlyArray<string> => {
	const all = foldable(layers)
	return all.every((each) => folded.includes(each)) ? [] : all
}

/** What stays folded once a layer is to be seen: the frames that hold it are opened, not itself. */
export const openedTo = (
	folded: ReadonlyArray<string>,
	layers: ReadonlyArray<Layer>,
	layer: string,
): ReadonlyArray<string> => {
	const found = layers.find((each) => each.id === layer)
	const above = found === undefined ? [] : around(layers, found).slice(1)
	return above.some((each) => folded.includes(each.id))
		? folded.filter((each) => !above.some((one) => one.id === each))
		: folded
}

/**
 * On the list: says each layer picked from then on, so what folds it away is opened, then scrolls
 * the list to its row when that is out of sight. The row may be drawn only once it is opened.
 */
export const ShowPicked = Mount.makeStream(
	"DesignTree.ShowPicked",
	{ args: { layer: Schema.NullOr(Schema.String) } },
	(node: HTMLElement, _args, changes) =>
		changes.pipe(
			Stream.flatMap(({ layer }) =>
				layer === null
					? Stream.empty
					: Stream.concat(
							Stream.make(layer),
							Stream.drain(
								Stream.fromEffect(
									Effect.andThen(
										Effect.sleep("50 millis"),
										Effect.sync(() => {
											node
												.querySelector(`[data-row="${CSS.escape(layer)}"]`)
												?.scrollIntoView({ block: "nearest" })
										}),
									),
								),
							),
						),
			),
		),
)

// ---- Kept in this browser ---------------------------------------------------------------------

const keyOf = (design: string) => `design-folded:${design}`
const Kept = Schema.fromJsonString(Schema.Array(Schema.String))

/** The frames folded in a design when it was last open here; none where nothing can be read. */
export const readFolds = (design: string) =>
	Effect.try({
		try: () => localStorage.getItem(keyOf(design)) ?? "[]",
		catch: () => "unreadable" as const,
	}).pipe(
		Effect.flatMap(Schema.decodeEffect(Kept)),
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	)

export const KeepFolds = AppCommand.make(
	"design/KeepFolds",
	{ args: { design: Schema.String, folded: Schema.Array(Schema.String) } },
	({ design, folded }) =>
		Effect.sync(() => {
			try {
				if (folded.length === 0) {
					localStorage.removeItem(keyOf(design))
				} else {
					localStorage.setItem(keyOf(design), JSON.stringify(folded))
				}
			} catch {
				// private browsing: they stay folded on this page
			}
		}),
)
