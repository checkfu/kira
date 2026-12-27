import { HomeType } from "@kira/board/Messages"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { READ_BACK } from "../Archiving.ts"
import { EditMessage, settledAs } from "../Kira.ts"
import { failedToast } from "../Toasts.ts"
import { onToastAction, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"

const UNDO_DELETE = "message:undo-delete"

/** The notice: where the message is, and which, so Undo finds it. */
export const deletedToast = (homeType: HomeType, home: string, id: string) =>
	showToast({
		id: `deleted:${id}`,
		title: "Message deleted",
		variant: "success",
		action: { label: "Undo", event: UNDO_DELETE, detail: [homeType, home, id] },
	})

const Message = UiSchema.TaggedEnum({
	Pressed: { homeType: HomeType, home: Schema.String, id: Schema.String },
	Settled: { id: Schema.String, reason: Schema.NullOr(Schema.String) },
})

export const UndoMessageDelete = Html.component({
	name: "UndoMessageDelete",
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(UNDO_DELETE, ([homeType, home, id]) =>
			Schema.is(HomeType)(homeType) && home !== undefined && id !== undefined && id !== ""
				? Message.Pressed({ homeType, home, id })
				: undefined,
		),
	],
	update: ($, message) =>
		Message.match(message, {
			Pressed: ({ homeType, home, id }) =>
				$.run(
					EditMessage.make({ homeType, home, id, field: "archived", was: true, to: false }).pipe(
						settledAs((reason) => Message.Settled({ id, reason })),
						Command.afterRefetch(READ_BACK),
					),
				),
			Settled: ({ id, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast(`message-restore:${id}`, "Couldn't restore the message", reason),
						),
		}),
	view: (h) => h.span.attrs({ hidden: true }),
})
