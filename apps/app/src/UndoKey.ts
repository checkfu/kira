import { Command, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { Schema } from "effect"
import { undoLast, undoToast } from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Ctrl+Z (⌘Z on a Mac) anywhere outside a text field puts back your own latest change, and a
// toast says how it went. Pressed again, it walks further back. In a text field the key is the
// field's own undo.

const UndoKeyMessage = UiSchema.TaggedEnum({
	Pressed: {},
	Settled: { reason: Schema.NullOr(Schema.String), left: Schema.optional(Schema.Int) },
})

/**
 * Whether the workspace's undo key listens on a route: a whiteboard takes back its own steps, and
 * a design's page keeps its undo and redo lines (design/Steps.ts), so the keys are theirs there.
 */
export const workspaceUndoOn = (route: string): boolean =>
	route !== "Whiteboard" && route !== "Design"

/** Listens for the undo key. It shows nothing. */
export const UndoKey = Html.component({
	name: "UndoKey",
	model: Schema.Struct({ busy: Schema.Boolean }),
	message: UndoKeyMessage,
	// an undo on its way is not after Back, forward or a reload: the key starts ready
	restore: false,
}).make({
	init: () => ({ busy: false }),
	subscriptions: () => [
		// in a text field the key is the field's own
		HtmlSubscription.shortcuts([{ key: "z", mod: true, message: UndoKeyMessage.Pressed() }]),
	],
	update: ($, message) =>
		UndoKeyMessage.match(message, {
			// one at a time: a second press waits for the first to land, or it would undo the same change
			Pressed: () =>
				$.model.busy
					? $.model
					: $.evolve({ busy: true }).run(
							undoLast().pipe(
								Command.map(({ reason, left }) =>
									UndoKeyMessage.Settled({ reason, ...(left === undefined ? {} : { left }) }),
								),
							),
						),
			Settled: ({ reason, left }) =>
				$.evolve({ busy: false }).send(ToastProvider, showToast(undoToast(reason, left))),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
