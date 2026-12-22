import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Queue, Schema, Stream } from "effect"
import { Faults, ProblemNote } from "./kira/Faults.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Says that something a person did ended in a fault of the code: the page and their words stay, and
// nothing else on it would show that the thing did not happen.

const FaultMessage = UiSchema.TaggedEnum({ Told: { note: Schema.UndefinedOr(ProblemNote) } })

/** The one toast, named so a later fault says it again in its place. */
const FAULT_TOAST = "fault"
export const FAULT_WORDS = {
	title: "Something went wrong",
	description: "That may not have been saved. What you wrote is still here: try again.",
} as const

export const FaultNote = Html.component({
	name: "FaultNote",
	model: Schema.Struct({}),
	message: FaultMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [
		Subscription.make("faults", "app", () =>
			Stream.callback<typeof FaultMessage.Type>((queue) =>
				Effect.flatMap(Effect.service(Faults), (faults) =>
					Effect.acquireRelease(
						Effect.sync(() =>
							faults.listen((note) => Queue.offerUnsafe(queue, FaultMessage.Told({ note }))),
						),
						(stop) => Effect.sync(stop),
					),
				),
			),
		),
	],
	update: ($, message) =>
		FaultMessage.match(message, {
			Told: ({ note }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({
						...(note ?? { id: FAULT_TOAST, ...FAULT_WORDS }),
						variant: "danger",
						timeout: 15_000,
					}),
				),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
