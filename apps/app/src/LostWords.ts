import { digestOf } from "@kira/board/TextDigest"
import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CopyText } from "./Clipboard.ts"
import {
	COPY_WORDS,
	UNTIL_CLOSED,
	onToastAction,
	showToast,
	ToastProvider,
} from "./ui/uicontext/components/Toast.ts"

// Words a person typed that the board would not keep, and that no field holds any more: said once,
// with the words themselves and a way to copy them.

/** Says these words were not kept, and why. `what` is what they were typed as: "the title". */
export const lostWordsToast = (lost: {
	/** what they were typed in: the same words lost there twice are said once, others beside them */
	readonly id: string
	readonly what: string
	/** none where nothing was written: a cell emptied, or a link picked */
	readonly words: string | null
	readonly reason: string
}) =>
	showToast({
		id: `words:lost:${lost.id}:${digestOf(lost.words ?? "")}`,
		title: `Couldn't save ${lost.what}. ${lost.reason}`,
		variant: "danger",
		...(lost.words !== null && {
			description: `You wrote: “${lost.words}”`,
			timeout: UNTIL_CLOSED,
			action: { label: "Copy", event: COPY_WORDS, detail: [lost.words] },
		}),
	})

const LostWordsMessage = UiSchema.TaggedEnum({
	Pressed: { words: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

/** Hears Copy on those toasts for the whole app, so it works once their page is left. It shows nothing. */
export const LostWords = Html.component({
	name: "LostWords",
	model: Schema.Struct({}),
	message: LostWordsMessage,
})
	.make({
		init: () => ({}),
		subscriptions: () => [
			onToastAction(COPY_WORDS, ([words]) =>
				words === undefined ? undefined : LostWordsMessage.Pressed({ words }),
			),
		],
		update: ($, message) =>
			LostWordsMessage.match(message, {
				Pressed: ({ words }) =>
					$.run(
						CopyText.make({ text: words, title: "Copied your words" }).pipe(
							Command.map(({ title, copied }) => LostWordsMessage.CopySettled({ title, copied })),
						),
					),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: "words:copied", title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) => h.span.attrs({ hidden: "" }),
	})
	.pipe(Component.provide(CopyText.layer))
