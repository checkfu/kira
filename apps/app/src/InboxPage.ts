import { waitingIn } from "@kira/board/ApprovalGroups"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { emptyState, InboxNotices, inTab, openRow } from "./InboxNotices.ts"
import { InboxSubject } from "./InboxSubject.ts"
import { ApprovalsOf, InboxOf } from "./Kira.ts"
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
	// kept while a notice is open over it, so its filter and its place are as they were left
	away: { display: "none" },
	// the hidden side column's button, where a page's bar has it
	bar: {
		display: "flex",
		alignItems: "center",
		height: density.header,
		paddingInline: 16,
		flexShrink: 0,
	},
	quiet: {
		flexGrow: 1,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: 16,
		// a bar's height again, so it sits in the middle of the page
		paddingBlockEnd: 44,
		fontSize: font.base,
		color: color.muted,
	},
	mark: { width: 112, opacity: 0.6 },
})

/** What an inbox with nothing open says: how many notifications are unread. */
export const unreadWords = (unread: number) =>
	unread === 0
		? "No unread notifications"
		: `${unread} unread ${unread === 1 ? "notification" : "notifications"}`

const InboxPageMessage = UiSchema.TaggedEnum({
	/** the window turned narrow, a phone's, or wide */
	ChangedWidth: { narrow: Schema.Boolean },
})

/**
 * The inbox's page. Beside the list (InboxSidebar.ts) it shows what the open notice is about, or,
 * with none open, a quiet mark and how many are unread. On a phone there is no room for both: it is
 * the list, and an open notice's record takes its place, with a way back.
 */
export const InboxPage = Html.component({
	name: "InboxPage",
	props: Schema.Struct({
		shows: Schema.Literals(["all", "mentions", "assigned", "bots", "approvals"]),
		open: InboxOpen,
		/** this site's address, for a doc's links to its own issues and docs */
		site: Schema.String,
	}),
	model: Schema.Struct({ narrow: Schema.Boolean }),
	message: InboxPageMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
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
		const { shows, open, site } = h.props
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const approvals = Option.getOrUndefined(AsyncResult.value(h.queries.approvals))
		const bots = [h.queries.hosted, h.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		const waits =
			waitingIn(approvals ?? []).length +
			askingCount(
				bots,
				Option.getOrUndefined(AsyncResult.value(h.queries.chats)),
				Option.getOrUndefined(AsyncResult.value(h.queries.groups))?.groups,
			)
		// said only once both are read: until then something may yet be listed
		const nothing =
			inbox !== undefined &&
			approvals !== undefined &&
			!(waits > 0 && (shows === "all" || shows === "approvals")) &&
			(shows === "approvals" || !inbox.entries.some((notice) => inTab(shows, notice)))
		const record = () => {
			switch (open._tag) {
				case "None":
					return null
				case "Notice":
					return InboxSubject(h, {
						key: `inbox-subject:${open.id}`,
						// a notice is only ever open beside one of the notice lists
						props: { notice: open.id, shows: shows === "approvals" ? "all" : shows, site },
					})
				case "Approval":
					return InboxApproval(h, {
						key: `inbox-approval:${open.id}`,
						props: { id: open.id, shows: shows === "approvals" ? "approvals" : "all" },
					})
			}
		}
		const subject = record()
		if (model.narrow) {
			return h.div.attrs(sx(styles.page)).children(
				h.div
					.key("list")
					.attrs(sx(styles.list, subject !== null && styles.away))
					.children(
						InboxNotices(h, { key: "inbox-notices", props: { shows, open: openRow(open) } }),
					),
				subject,
			)
		}
		return h.div.attrs(sx(styles.page)).children(
			subject !== null
				? subject
				: [
						h.div.key("bar").attrs(sx(styles.bar)).children(ShowSidebarButton(h)),
						nothing
							? emptyState(h, shows)
							: h.div
									.key("quiet")
									.attrs(sx(styles.quiet))
									.children(
										h.div.attrs(sx(styles.mark)).children(EmptyArt(h, "tray")),
										inbox !== undefined && h.p.children(unreadWords(inbox.unread.all + waits)),
									),
					],
		)
	}),
})
