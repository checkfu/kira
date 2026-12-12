import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema, Stream } from "effect"
import { commandKey, presses, typing } from "./Keys.ts"
import { undoLast, undoToast } from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Ctrl+Z (⌘Z on a Mac) anywhere outside a text field puts back your own latest change, and a
// toast says how it went. Pressed again, it walks further back. In a text field the key is the
// field's own undo.

const UndoKeyMessage = UiSchema.TaggedEnum({
	Pressed: {},
	Settled: { reason: Schema.NullOr(Schema.String), left: Schema.optional(Schema.Int) },
})

const undoPresses = presses(
	(event) =>
		commandKey(event) &&
		!event.shiftKey &&
		!event.altKey &&
		event.key.toLowerCase() === "z" &&
		!typing(),
)

/** Listens for the undo key. It shows nothing. */
export const UndoKey = Html.component({
	name: "UndoKey",
	model: Schema.Struct({ busy: Schema.Boolean }),
	message: UndoKeyMessage,
}).make({
	init: () => ({ busy: false }),
	subscriptions: () => [
		Subscription.make("undo-key", "document", () =>
			undoPresses.pipe(Stream.map(() => UndoKeyMessage.Pressed())),
		),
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
