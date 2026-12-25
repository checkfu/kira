import type { CanvasChange } from "@kira/board/Designs"
import { Schema } from "effect"
import type { Layer } from "./StageTypes.ts"
import { labelOf } from "./LayerLabels.ts"

type Change = typeof CanvasChange.Type

// A layer someone deleted stays on the board, marked, and takes whatever was changed on it or drawn
// in it since: a change sent late (from a page that was offline) is kept there, where nobody sees it.

/** A layer that was deleted under a change, by its id and what it was called. */
export const Gone = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Gone = typeof Gone.Type

/** The layer something was put in; none where it stands on the page. */
const parentOf = (home: Extract<Change, { _tag: "AddLayer" }>["home"]): string | undefined =>
	"parent" in home ? home.parent : undefined

/** The layer a change was made on or put something in; none for one that deletes a layer. */
const madeOn = (change: Change): string | undefined => {
	switch (change._tag) {
		case "AddLayer":
			return parentOf(change.home)
		case "SetLayer":
			return change.slot === "deleted" ? undefined : change.layer
		case "MoveLayer":
			return parentOf(change.home) ?? change.layer
		case "SetStyle":
			return change.layer
		default:
			return undefined
	}
}

/**
 * The layers these changes were kept in out of sight: each was on the canvas as they were made
 * (`before`), and is no longer among the layers the board answered with (`there`). Of one inside
 * another that is gone too, the outer one: bringing that back shows both.
 */
export const goneUnder = (
	changes: ReadonlyArray<Change>,
	before: ReadonlyArray<Layer>,
	there: ReadonlyArray<string>,
): ReadonlyArray<Gone> => {
	const was = new Map(before.map((layer) => [layer.id, layer]))
	const stands = new Set(there)
	const gone = new Map<string, Gone>()
	for (const change of changes) {
		let at = was.get(madeOn(change) ?? "")
		let outer: Layer | undefined
		while (at !== undefined) {
			outer = stands.has(at.id) ? outer : at
			at = was.get(at.parent ?? "")
		}
		if (outer !== undefined) {
			gone.set(outer.id, { id: outer.id, name: labelOf(outer) })
		}
	}
	return [...gone.values()]
}
