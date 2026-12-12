import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PurgeIssue, settledAs } from "../Kira.ts"
import { record } from "../RecordPage.ts"
import { AppRoute } from "../routes.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// An archived issue says so, and can be deleted for good: asked about first, then erased, and
// the reader is taken back to the list. The part runs it all; a live issue draws nothing.

const RemovalMessage = UiSchema.TaggedEnum({
	ClickedPurge: {},
	Canceled: {},
	Confirmed: {},
	Purged: { reason: Schema.NullOr(Schema.String) },
	Left: {},
})

const styles = stylex.create({
	// its parts sit in the page's own column
	root: { display: "contents" },
	purge: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.danger,
		font: "inherit",
		textDecoration: { default: "none", ":hover": "underline" },
		cursor: "pointer",
	},
})

export const IssueRemoval = Html.component({
	name: "IssueRemoval",
	props: Schema.Struct({
		id: Schema.String,
		number: Schema.Int,
		/** the issue's key, as the question names it */
		name: Schema.String,
		archived: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** asking whether to erase the issue for good */
		asking: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: RemovalMessage,
}).make({
	init: () => ({ asking: false, error: null }),
	update: ($, message) =>
		RemovalMessage.match(message, {
			ClickedPurge: () => $.evolve({ asking: true, error: null }),
			Canceled: () => $.evolve({ asking: false }),
			Confirmed: () =>
				$.evolve({ asking: false }).run(
					PurgeIssue.make({ id: $.props.id, number: $.props.number }).pipe(
						settledAs((reason) => RemovalMessage.Purged({ reason })),
					),
				),
			// the issue is gone: say so, and go back to the list
			Purged: ({ reason }) =>
				reason === null
					? $.send(
							ToastProvider,
							showToast({ id: "purged", title: "Deleted for good", variant: "success" }),
						).run(Router.push(AppRoute, AppRoute.Issues()).pipe(Command.as(RemovalMessage.Left())))
					: $.evolve({ error: reason }),
			Left: () => $.model,
		}),
	view: (h, model) =>
		h.div.attrs(sx(styles.root)).children(
			h.props.archived &&
				h.p.attrs({ role: "status", ...sx(record.archived) }).children(
					"This issue is archived. Restore it to change it, or ",
					h.button
						.attrs({ type: "button", ...sx(styles.purge) })
						.on("click", RemovalMessage.ClickedPurge())
						.children("delete it for good"),
					".",
				),
			ConfirmDialog(h, {
				key: "purge",
				open: model.asking,
				title: `Delete ${h.props.name} for good?`,
				description:
					"Its title, description and thread are erased, and its history keeps only who changed what and when. This can't be undone.",
				confirmLabel: "Delete for good",
				onCancel: RemovalMessage.Canceled(),
				onConfirm: RemovalMessage.Confirmed(),
			}),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(record.error) }).children(model.error),
		),
})
