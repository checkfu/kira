import type { CanvasChange } from "@kira/board/Designs"
import { Schema } from "effect"
import { listed } from "../ScheduleWords.ts"
import { UNTIL_CLOSED, showToast } from "../ui/uicontext/components/Toast.ts"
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
 * The layers something was kept in out of sight: each was on the canvas as it was made (`before`),
 * and is no longer among the layers the board answered with (`there`). Of one inside another that
 * is gone too, the outer one: bringing that back shows both. `on`: the layers it was made on.
 */
export const goneOf = (
	on: ReadonlyArray<string | undefined>,
	before: ReadonlyArray<Layer>,
	there: ReadonlyArray<string>,
): ReadonlyArray<Gone> => {
	const was = new Map(before.map((layer) => [layer.id, layer]))
	const stands = new Set(there)
	const gone = new Map<string, Gone>()
	for (const id of on) {
		let at = was.get(id ?? "")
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

/** The layers these changes were kept in out of sight. */
export const goneUnder = (
	changes: ReadonlyArray<Change>,
	before: ReadonlyArray<Layer>,
	there: ReadonlyArray<string>,
): ReadonlyArray<Gone> => goneOf(changes.map(madeOn), before, there)

/** The toast's event for bringing back what was deleted under someone's work, one for each design. */
export const broughtBackEvent = (id: string) => `design:brought-back:${id}`

/** Says what was deleted under someone's work in a design, and offers it back. */
export const goneToast = (design: string, gone: ReadonlyArray<Gone>) => {
	const one = gone.length === 1
	return showToast({
		id: `layers:gone:${gone.map(({ id }) => id).join()}`,
		title: `${listed(gone.map(({ name }) => `“${name}”`))} ${one ? "was" : "were"} deleted while you were working on ${one ? "it" : "them"}. Your work is kept inside.`,
		variant: "danger",
		timeout: UNTIL_CLOSED,
		action: {
			label: one ? "Bring it back" : "Bring them back",
			event: broughtBackEvent(design),
			detail: gone.map(({ id }) => id),
		},
	})
}
