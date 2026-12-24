import { Command, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { Schema } from "effect"
import { UndoInside } from "@kira/board/Api"
import type { AppRoute } from "./routes.ts"
import { afterStep, NO_STEPS, redoLine, Steps } from "./design/Steps.ts"
import {
	NOTHING_TO_REDO,
	redoToast,
	undoChange,
	undoLast,
	undoLastIn,
	undoToast,
	UndoSettled,
} from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Ctrl+Z (⌘Z on a Mac) anywhere outside a text field puts back your own latest change, and a
// toast says how it went. Pressed again, it walks further back. On the page of a doc, a
// table or a row it keeps to the changes made to that. ⌘⇧Z puts back what the newest undo there
// took. In a text field the keys are the field's own.

const UndoKeyMessage = UiSchema.TaggedEnum({
	PressedUndo: {},
	PressedRedo: {},
	/** `redid`: the line a redo went by; null after an undo */
	Settled: { redid: Schema.NullOr(Schema.Int), settled: UndoSettled },
})

const settledBy = (redid: number | null) => (settled: typeof UndoSettled.Type) =>
	UndoKeyMessage.Settled({ redid, settled })

/**
 * Whether the workspace's undo key listens on a route: a whiteboard takes back its own steps, and
 * a design's page keeps its undo and redo lines (design/Steps.ts), so the keys are theirs there.
 */
export const workspaceUndoOn = (route: string): boolean =>
	route !== "Whiteboard" && route !== "Design"

/** What the undo key keeps to on a page: the doc, table or row it shows; null for the workspace. */
export const undoInside = (route: typeof AppRoute.Type): typeof UndoInside.Type | null => {
	switch (route._tag) {
		case "Doc":
			return { type: "doc", id: route.params.id }
		case "Table":
			return { type: "table", id: route.params.id }
		case "Row":
			return { type: "row", id: route.params.id }
		default:
			return null
	}
}

/** Listens for the undo and redo keys. It shows nothing. */
export const UndoKey = Html.component({
	name: "UndoKey",
	props: Schema.Struct({ inside: Schema.NullOr(UndoInside) }),
	model: Schema.Struct({
		steps: Steps,
		/** what the steps were undone inside of: a redo elsewhere would change what is not shown */
		inside: Schema.NullOr(UndoInside),
	}),
	message: UndoKeyMessage,
	// an undo on its way is not after Back, forward or a reload: the key starts ready
	restore: false,
}).make({
	init: ({ inside }) => ({ steps: NO_STEPS, inside }),
	subscriptions: () => [
		// in a text field the keys are the field's own. A row without shift takes the shifted key too:
		// SEEN, ⌘⇧Z took back one more change. So redo's goes first
		HtmlSubscription.shortcuts([
			{ key: "z", mod: true, shift: true, message: UndoKeyMessage.PressedRedo() },
			{ key: "z", mod: true, message: UndoKeyMessage.PressedUndo() },
		]),
	],
	update: ($, message) => {
		const { inside } = $.props
		const here = $.model.inside?.type === inside?.type && $.model.inside?.id === inside?.id
		const steps = here ? $.model.steps : { ...$.model.steps, redo: [] }
		const busy = { steps: { ...steps, busy: true }, inside }
		return UndoKeyMessage.match(message, {
			// one at a time: a second press waits for the first to land, or it would undo the same change
			PressedUndo: () =>
				steps.busy
					? $.model
					: $.evolve(busy).run(
							(inside === null ? undoLast() : undoLastIn(inside)).pipe(
								Command.map(settledBy(null)),
							),
						),
			PressedRedo: () => {
				const line = redoLine(steps)
				if (steps.busy) {
					return $.model
				}
				return line === undefined
					? $.set($.model).send(ToastProvider, showToast(NOTHING_TO_REDO))
					: $.evolve(busy).run(undoChange(line).pipe(Command.map(settledBy(line))))
			},
			Settled: ({ redid, settled: { reason, left, line, what } }) =>
				$.evolve({
					steps: afterStep($.model.steps, {
						by: redid === null ? "undo" : "redo",
						from: redid,
						done: reason === null,
						line,
					}),
				}).send(
					ToastProvider,
					showToast(
						redid === null ? undoToast(reason, left, undefined, what) : redoToast(reason, left),
					),
				),
		})
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})
