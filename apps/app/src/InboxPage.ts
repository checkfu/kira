import { waitingIn } from "@kira/board/ApprovalGroups"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { emptyState, InboxNotices } from "./InboxNotices.ts"
import { InboxSubject } from "./InboxSubject.ts"
import { openRow } from "./InboxRows.ts"
import { ApprovalsOf, GetMe, InboxOf } from "./Kira.ts"
import { InboxApproval } from "./InboxApproval.ts"
import { askingCount, BOT_WAITS } from "./InboxBots.ts"
import { onNarrow } from "./Narrow.ts"
import { InboxOpen } from "./routes.ts"
import { ShowSidebarButton } from "./ui/uicontext/components/AppShell.ts"
import { EmptyArt } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 },
	// the list as a phone's page: inset as the side column insets it
	list: { flexGrow: 1, minHeight: 0, overflowY: "auto", paddingBlock: 8, paddingInline: 8 },
	// kept while a notice is open over it, so its place is as it was left
	away: { display: "none" },
	// the hidden side column's button, where a page's bar has it
	bar: {
		display: "flex",
		gap: 8,
		paddingBlock: 8,
		paddingInline: 12,
		alignItems: "center",
	},
	quiet: {
		flexGrow: 1,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: 12,
		paddingInline: 24,
		textAlign: "center",
		color: color.muted,
		fontSize: font.sm,
	},
	mark: { width: 112, opacity: 0.6 },
})

/** What an inbox with something in it says, in words: how many rows there are. */
const waitingWords = (count: number) =>
	`${count} ${count === 1 ? "thing" : "things"} waiting on you`

const InboxPageMessage = UiSchema.TaggedEnum({
	/** the window turned narrow, a phone's, or wide */
	ChangedWidth: { narrow: Schema.Boolean },
})

/**
 * The inbox's page. Beside the list (InboxSidebar.ts) it shows what the open notice is about, or,
 * with none open, the tray and how many things wait. On a phone there is no room for both: it is
 * the list, and an open notice's record takes its place, with a way back.
 */
export const InboxPage = Html.component({
	name: "InboxPage",
	props: Schema.Struct({
		open: InboxOpen,
		/** this site's address, for a doc's links to its own issues and docs */
		site: Schema.String,
	}),
	model: Schema.Struct({ narrow: Schema.Boolean }),
	message: InboxPageMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
		...BOT_WAITS,
	},
}).make({
	init: () => ({ narrow: false }),
	update: ($, message) =>
		InboxPageMessage.match(message, { ChangedWidth: ({ narrow }) => $.evolve({ narrow }) }),
	subscriptions: () => [onNarrow((narrow) => InboxPageMessage.ChangedWidth({ narrow }))],
	head: () => [Head.title("Inbox")],
	view: keptDrawn((h, model) => {
		const { open, site } = h.props
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? null
		const approvals = Option.getOrUndefined(AsyncResult.value(h.queries.approvals))
		const bots = [h.queries.hosted, h.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		// how many rows the list holds: what the board lists, the commands that wait on this
		// person's yes, and the conversations of their bots that wait
		const count =
			(inbox?.unread.all ?? 0) +
			waitingIn(approvals ?? []).filter(({ approvals }) =>
				approvals.some((each) => each.for === me),
			).length +
			askingCount(
				bots,
				Option.getOrUndefined(AsyncResult.value(h.queries.chats)),
				Option.getOrUndefined(AsyncResult.value(h.queries.groups))?.groups,
			)
		const record = () => {
			switch (open._tag) {
				case "None":
					return null
				case "Notice":
					return InboxSubject(h, {
						key: `inbox-subject:${open.id}`,
						props: { notice: open.id, site },
					})
				case "Approval":
					return InboxApproval(h, { key: `inbox-approval:${open.id}`, props: { id: open.id } })
			}
		}
		const subject = record()
		if (model.narrow) {
			return h.div.attrs(sx(styles.page)).children(
				h.div
					.key("list")
					.attrs(sx(styles.list, subject !== null && styles.away))
					.children(InboxNotices(h, { key: "inbox-notices", props: { open: openRow(open) } })),
				subject,
			)
		}
		return h.div.attrs(sx(styles.page)).children(
			subject !== null
				? subject
				: [
						h.div.key("bar").attrs(sx(styles.bar)).children(ShowSidebarButton(h)),
						// said only once both are read: until then something may yet be listed
						inbox === undefined || approvals === undefined
							? null
							: count === 0
								? emptyState(h)
								: h.div
										.key("quiet")
										.attrs(sx(styles.quiet))
										.children(
											h.div.attrs(sx(styles.mark)).children(EmptyArt(h, "tray")),
											h.p.children(waitingWords(count)),
										),
					],
		)
	}),
})
