import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CopyText, linkCopied } from "./Clipboard.ts"
import { recordButton } from "./RecordPage.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Copy link in a record's bar: an issue's, a project's, a doc's and a table's alike. The round link
// icon; a press copies the record's whole address and a toast says whose link it is, or why not.

const CopyLinkMessage = UiSchema.TaggedEnum({
	Clicked: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

export const CopyLink = Html.component({
	name: "CopyLink",
	props: Schema.Struct({
		/** the record's path on this site */
		href: Schema.String,
		/** the button's name: "Copy doc link" */
		label: Schema.String,
		/** what the toast calls the record: an issue's key, the rest's title */
		of: Schema.String,
	}),
	model: Schema.Struct({}),
	message: CopyLinkMessage,
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			CopyLinkMessage.match(message, {
				Clicked: () =>
					$.run(CopyText.make({ text: $.props.href, here: true, title: linkCopied($.props.of) })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) => recordButton(h, "link", h.props.label, CopyLinkMessage.Clicked()),
	})
	.pipe(Component.provide(CopyText.layer))
