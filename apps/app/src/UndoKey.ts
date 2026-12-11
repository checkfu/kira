import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import type { Cause } from "effect"
import { Effect, Queue, Schema, Stream } from "effect"
import { undoLast, undoToast } from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Ctrl+Z (⌘Z on a Mac) anywhere outside a text field puts back your own latest change, and a
// toast says how it went. Pressed again, it walks further back. In a text field the key is the
// field's own undo.

const UndoKeyMessage = UiSchema.TaggedEnum({
	Pressed: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** Typing somewhere: the key belongs to the field there. */
const typing = () =>
	document.activeElement?.matches(
		"input, textarea, select, [contenteditable]:not([contenteditable='false'])",
	) === true

const listenerFor = (queue: Queue.Queue<void, Cause.Done>) => (event: KeyboardEvent) => {
	const mod = navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey
	if (
		mod &&
		!event.shiftKey &&
		!event.altKey &&
		event.key.toLowerCase() === "z" &&
		!event.repeat &&
		!typing()
	) {
		event.preventDefault()
		Queue.offerUnsafe(queue, undefined)
	}
}

const presses = Stream.callback<void>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const listener = listenerFor(queue)
			document.addEventListener("keydown", listener)
			return listener
		}),
		(listener) => Effect.sync(() => document.removeEventListener("keydown", listener)),
	),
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
			presses.pipe(Stream.map(() => UndoKeyMessage.Pressed())),
		),
	],
	update: ($, message) =>
		UndoKeyMessage.match(message, {
			// one at a time: a second press waits for the first to land, or it would undo the same change
			Pressed: () =>
				$.model.busy
					? $.model
					: $.evolve({ busy: true }).run(
							undoLast().pipe(Command.map(({ reason }) => UndoKeyMessage.Settled({ reason }))),
						),
			Settled: ({ reason }) =>
				$.evolve({ busy: false }).send(ToastProvider, showToast(undoToast(reason))),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
