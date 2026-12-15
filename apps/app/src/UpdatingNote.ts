import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Queue, Schema, Stream } from "effect"
import { Waiting } from "./kira/Waiting.ts"
import { closeToast, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// While the server is being updated, a change the client has to ask again for goes through once the
// update is done, and for up to about half a minute nothing on the page says so. This says it, in
// a toast kept until the wait is over, and says nothing for a call answered the first time.

const UpdatingMessage = UiSchema.TaggedEnum({ Counted: { count: Schema.Int } })

/** The one toast, named so a later one replaces it and the end of the wait closes it. */
export const UPDATING_TOAST = "updating"
export const UPDATING_WORDS = {
	title: "Kira is updating",
	description: "What you asked for is waiting and comes through in a moment. Nothing is lost.",
} as const

/** Whether calls are being waited out: the one thing the note's state holds. */
const Standing = Schema.Union([
	Schema.TaggedStruct("Quiet", {}),
	Schema.TaggedStruct("Waiting", {}),
])

export const UpdatingNote = Html.component({
	name: "UpdatingNote",
	model: Schema.Struct({ standing: Standing }),
	message: UpdatingMessage,
}).make({
	init: () => ({ standing: { _tag: "Quiet" as const } }),
	subscriptions: () => [
		Subscription.make("updating-count", "app", () =>
			Stream.callback<typeof UpdatingMessage.Type>((queue) =>
				Effect.flatMap(Effect.service(Waiting), (waiting) =>
					Effect.acquireRelease(
						Effect.sync(() => {
							// the count as it stands now, then each change
							Queue.offerUnsafe(queue, UpdatingMessage.Counted({ count: waiting.count() }))
							return waiting.listen((count) =>
								Queue.offerUnsafe(queue, UpdatingMessage.Counted({ count })),
							)
						}),
						(stop) => Effect.sync(stop),
					),
				),
			),
		),
	],
	update: ($, message) =>
		UpdatingMessage.match(message, {
			Counted: ({ count }) => {
				const now = $.model.standing._tag
				if (count > 0 && now === "Quiet") {
					return $.evolve({ standing: { _tag: "Waiting" } }).send(
						ToastProvider,
						showToast({ id: UPDATING_TOAST, ...UPDATING_WORDS, timeout: 0 }),
					)
				}
				if (count === 0 && now === "Waiting") {
					return $.evolve({ standing: { _tag: "Quiet" } }).send(
						ToastProvider,
						closeToast(UPDATING_TOAST),
					)
				}
				return $.evolve({})
			},
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
