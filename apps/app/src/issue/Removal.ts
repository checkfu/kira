import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PurgeIssue, settledAs } from "../Kira.ts"
import { ArchivedBanner } from "../ArchivedBanner.ts"
import { record } from "../RecordPage.ts"
import { AppRoute } from "../routes.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"

// An archived issue says so, as every archived record's page does, with Restore, and can be deleted
// for good: asked about first, then erased, and the reader is taken back to the list. The part runs
// it all but Restore, which the issue's page does; a live issue draws nothing.

const RemovalMessage = UiSchema.TaggedEnum({
	ClickedRestore: {},
	ClickedPurge: {},
	Canceled: {},
	Confirmed: {},
	Purged: { reason: Schema.NullOr(Schema.String) },
	Left: {},
})

// its parts sit in the page's own column
const styles = stylex.create({ root: { display: "contents" } })

/** What the part asks of the issue's page: Restore was pressed in the banner. */
const RemovalEvents = UiSchema.TaggedEnum({ RequestedRestore: {} })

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
	events: RemovalEvents,
}).make({
	init: () => ({ asking: false, error: null }),
	update: ($, message) =>
		RemovalMessage.match(message, {
			ClickedRestore: () => $.emit(RemovalEvents.RequestedRestore()),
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
				ArchivedBanner(h, {
					what: "issue",
					restore: { pressed: RemovalMessage.ClickedRestore() },
					more: Button(h, { size: "sm", emphasis: "ghost", tone: "danger" })
						.on("click", RemovalMessage.ClickedPurge())
						.children("Delete for good"),
				}),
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
