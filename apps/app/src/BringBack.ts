import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditCanvas, failureText } from "./Kira.ts"
import { failedToast } from "./Toasts.ts"
import { onToastAction, ToastProvider } from "./ui/uicontext/components/Toast.ts"

/** The toast's event for bringing back layers deleted under someone's work: the design, then the layers. */
export const BRING_BACK = "design:bring-back"

const BringBackMessage = UiSchema.TaggedEnum({
	Pressed: { design: Schema.String, layers: Schema.Array(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** Hears it for the whole app: the toast stays until it is closed, its design's page may not. It shows nothing. */
export const BringBack = Html.component({
	name: "BringBack",
	model: Schema.Struct({}),
	message: BringBackMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(BRING_BACK, ([design, ...layers]) =>
			design === undefined ? undefined : BringBackMessage.Pressed({ design, layers }),
		),
	],
	update: ($, message) =>
		BringBackMessage.match(message, {
			Pressed: ({ design, layers }) =>
				$.run(
					EditCanvas.make({
						id: design,
						changes: layers.map((layer) => ({
							_tag: "SetLayer" as const,
							layer,
							slot: "deleted" as const,
							value: "",
						})),
					}).pipe(
						Command.match({
							onSuccess: ({ outcomes }) =>
								BringBackMessage.Settled({
									reason: outcomes.every((each) => each === "applied" || each === "nothing")
										? null
										: "It is not in the design any more.",
								}),
							onFailure: (failure) => BringBackMessage.Settled({ reason: failureText(failure) }),
						}),
					),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast("design:bring-back", "Couldn't bring it back", reason),
						),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
