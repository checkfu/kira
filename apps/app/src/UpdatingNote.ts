import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Queue, Schema, Stream } from "effect"
import { Unsent, Waiting } from "./kira/Waiting.ts"
import { leavePrompt } from "./SaveAfterPause.ts"
import { closeToast, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Two waits the client sits out by itself, which nothing on the page would otherwise tell: a call
// asked again while the server is being updated, and a change sent again while the board can't be
// reached. Each is said in a toast kept until its wait is over, and a call answered the first time
// says nothing. A change not sent yet is on this page alone, so leaving it is asked about.

const WAITS = ["updating", "unsent"] as const
const Wait = Schema.Literals(WAITS)
type Wait = typeof Wait.Type

const UpdatingMessage = UiSchema.TaggedEnum({ Counted: { wait: Wait, count: Schema.Int } })

export const UPDATING_WORDS = {
	title: "kira is updating",
	description: "What you asked for is waiting and comes through in a moment. Nothing is lost.",
} as const
export const UNSENT_WORDS = {
	title: "Not saved yet",
	description: "kira can't be reached. Keep this page open: your changes are sent when it can.",
} as const

const WORDS = { updating: UPDATING_WORDS, unsent: UNSENT_WORDS }
const COUNTS = { updating: Waiting, unsent: Unsent }

export const UpdatingNote = Html.component({
	name: "UpdatingNote",
	/** the waits going on now */
	model: Schema.Struct({ said: Schema.Array(Wait) }),
	message: UpdatingMessage,
}).make({
	init: () => ({ said: [] }),
	subscriptions: ($) => [
		...WAITS.map((wait) =>
			Subscription.make(`${wait}-count`, "app", () =>
				Stream.callback<typeof UpdatingMessage.Type>((queue) => {
					const tell = (count: number) =>
						Queue.offerUnsafe(queue, UpdatingMessage.Counted({ wait, count }))
					return Effect.flatMap(Effect.service(COUNTS[wait]), (waiting) =>
						Effect.acquireRelease(
							Effect.sync(() => {
								// the count as it stands now, then each change
								tell(waiting.count())
								return waiting.listen(tell)
							}),
							(stop) => Effect.sync(stop),
						),
					)
				}),
			),
		),
		$.model.said.includes("unsent") && Subscription.make("unsent-leave", "", () => leavePrompt),
	],
	update: ($, message) =>
		UpdatingMessage.match(message, {
			Counted: ({ wait, count }) => {
				const said = $.model.said.includes(wait)
				if (count > 0 && !said) {
					return $.evolve({ said: [...$.model.said, wait] }).send(
						ToastProvider,
						showToast({ id: wait, ...WORDS[wait], timeout: 0 }),
					)
				}
				if (count === 0 && said) {
					return $.evolve({ said: $.model.said.filter((each) => each !== wait) }).send(
						ToastProvider,
						closeToast(wait),
					)
				}
				return $.evolve({})
			},
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
