import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Docs, PurgeIssue, settledAs } from "../Kira.ts"
import { lookingSource } from "../Looking.ts"
import { ArchivedBanner } from "../ArchivedBanner.ts"
import { AppRoute } from "../routes.ts"
import { stillOpen } from "../StillOpen.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"

// An archived issue says so, as every archived record's page does, with Restore, and can be deleted
// for good: asked about first, then erased, and the reader is taken back to the list. The part runs
// it all but Restore, which the issue's page does; a live issue draws nothing.

const RemovalMessage = UiSchema.TaggedEnum({
	ClickedRestore: {},
	ClickedPurge: {},
	Canceled: {},
	Confirmed: {},
	Purged: { reason: Schema.NullOr(Schema.String) },
})

// its parts sit in the page's own column
const styles = stylex.create({ root: { display: "contents" } })

/** What the part asks of the issue's page: Restore was pressed in the banner. */
const RemovalEvents = UiSchema.TaggedEnum({ RequestedRestore: {} })

/** What goes with an issue: `docs` is how many docs, whiteboards and designs are on it, null until each was read. */
const purgeMeans = (docs: number | null): string =>
	`Its title, description, comments and files are erased${
		docs === 0
			? ""
			: docs === null
				? ", and so is every doc, whiteboard and design on it, with all that is in them"
				: docs === 1
					? ", and so is the 1 doc, whiteboard or design on it, with all that is in it"
					: `, and so are the ${docs} docs, whiteboards and designs on it, with all that is in them`
	}. Its history keeps only who changed what and when. This can't be undone.`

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
	reads: { looking: lookingSource },
	// read once it is asked: a list is of one kind, and one put away goes too
	queries: {
		docs: {
			query: Docs,
			args: ({ model, props }) =>
				model.asking ? { filter: { issue: props.id, archived: true } } : undefined,
		},
		whiteboards: {
			query: Docs,
			args: ({ model, props }) =>
				model.asking
					? { filter: { issue: props.id, archived: true, kind: "whiteboard" as const } }
					: undefined,
		},
		designs: {
			query: Docs,
			args: ({ model, props }) =>
				model.asking
					? { filter: { issue: props.id, archived: true, kind: "design" as const } }
					: undefined,
		},
	},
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
						).run(Router.push(AppRoute, AppRoute.Issues()).pipe(Command.asNoop))
					: $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const { docs, whiteboards, designs } = h.queries
		const read = Option.all([stillOpen(docs), stillOpen(whiteboards), stillOpen(designs)])
		return h.div.attrs(sx(styles.root)).children(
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
				description: purgeMeans(
					Option.match(read, { onNone: () => null, onSome: (lists) => lists.flat().length }),
				),
				confirmLabel: "Delete for good",
				onCancel: RemovalMessage.Canceled(),
				onConfirm: RemovalMessage.Confirmed(),
			}),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
