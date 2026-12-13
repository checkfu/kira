import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { isNoticeReason, isSubjectType } from "@kira/board/Notices"
import type { AutomationNotice, InboxNotice } from "@kira/board/Notices"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	actorsOf,
	Bots,
	BotNames,
	GetMe,
	InboxOf,
	MarkAutomationNotice,
	MarkNotice,
	People,
	prefixShown,
	nameOf,
	settledAs,
} from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { ApprovalCards } from "./ApprovalCards.ts"
import { atMessage, automationHref, inboxHref, noticeHref } from "./routes.ts"
import type { InboxShows } from "./routes.ts"
import type { Actor } from "./Issue.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Inbox } from "./ui/uicontext/components/Inbox.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ListPageKeys } from "./ui/uicontext/components/CollectionFocus.ts"

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		width: "100%",
		minHeight: 0,
		flexGrow: 1,
		boxSizing: "border-box",
		paddingBlock: 8,
	},
})

/** What happened, in the words a row says it: "Ada mentioned you". */
export const whatHappened = (notice: InboxNotice, who: string) => {
	const more = notice.count > 1 ? ` · ${notice.count} new` : ""
	const via = notice.via === null ? "" : ` via ${notice.via}`
	const said = {
		mention: `${who}${via} mentioned you`,
		assigned: `${who}${via} assigned it to you`,
		regressed: "It came back after it was resolved",
		lead: `${who}${via} finished the last open issue`,
		update: `${who}${via} posted an update`,
		status: `${who}${via} changed its status`,
		suggested: `${who}${via} suggested changes`,
		unassigned:
			notice.subjectType === "issue"
				? `${who}${via} removed its assignee from the workspace`
				: `${who}${via} removed its lead from the workspace`,
		reply: `${who}${via} replied`,
	}
	// a reason added since this page was loaded: said in general words
	return `${isNoticeReason(notice.reason) ? said[notice.reason] : `${who}${via} did something there`}${more}`
}

/** A notice as an inbox row: its subject, what happened, and a link to it. */
const rowOf = (
	notice: InboxNotice,
	prefix: string,
	actors: ReadonlyArray<Actor>,
	shows: InboxShows,
): InboxItem => {
	const issue = notice.subjectType === "issue" && notice.number !== null
	const via = notice.via === null ? null : nameOf(actors, notice.via)
	return {
		id: String(notice.id),
		title: notice.title,
		summary: whatHappened({ ...notice, via }, nameOf(actors, notice.by)),
		...(notice.excerpt === null ? {} : { detail: notice.excerpt }),
		...(issue ? { prefix: `${prefix}-${notice.number}` } : {}),
		// it opens beside the inbox, at the message behind it; the panel links to its own page. A kind
		// of subject added since this page was loaded opens where the server says.
		href:
			!isSubjectType(notice.subjectType) && notice.path !== null
				? notice.path
				: `${noticeHref(shows, String(notice.id))}${atMessage(notice.message)}`,
		at: new Date(notice.at).toISOString(),
		read: notice.state !== "unread",
	}
}

/** What an automation told this person, as a row: its id marked apart, linking to the automation. */
const AUTOMATION_ROW = "automation:"
const automationRowOf = (notice: AutomationNotice): InboxItem => ({
	id: `${AUTOMATION_ROW}${notice.id}`,
	title: notice.title,
	// it says why outright: "It turned itself off: 3 runs in a row failed."
	summary: notice.why,
	href: automationHref(notice.automation),
	at: new Date(notice.at).toISOString(),
	read: notice.state !== "unread",
})

const InboxPageMessage = UiSchema.TaggedEnum({
	Opened: { item: Schema.String },
	Read: { items: Schema.Array(Schema.String), read: Schema.Boolean },
	Done: { item: Schema.String },
	Marked: { reason: Schema.NullOr(Schema.String) },
})

/**
 * The signed-in person's inbox: what needs them, newest first. Opening a row
 * goes to its issue or project and marks it read; done takes it out until
 * something new happens there.
 */
export const InboxPage = Html.component({
	name: "InboxPage",
	// the shell's clock: this screen says how long ago things were
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		shows: Schema.Literals(["all", "mentions", "assigned", "approvals"]),
		open: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: InboxPageMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($, message) => {
		const marked = settledAs((reason) => InboxPageMessage.Marked({ reason }))
		const mark = (item: string, state: "read" | "unread" | "done") =>
			item.startsWith(AUTOMATION_ROW)
				? MarkAutomationNotice.make({ id: Number(item.slice(AUTOMATION_ROW.length)), state }).pipe(
						marked,
					)
				: MarkNotice.make({ id: Number(item), state }).pipe(marked)
		return InboxPageMessage.match(message, {
			// the row is a link: the page it names opens on its own
			Opened: ({ item }) => $.run(mark(item, "read")),
			Read: ({ items, read }) => {
				const [first, ...rest] = items.map((item) => mark(item, read ? "read" : "unread"))
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			Done: ({ item }) => $.run(mark(item, "done")),
			Marked: ({ reason }) =>
				reason === null
					? $.model
					: $.send(ToastProvider, showToast({ id: "inbox", title: reason, variant: "danger" })),
		})
	},
	head: () => [Head.title("Inbox")],
	view: (h) => {
		const now = nowOf(h)
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const shown = (inbox?.entries ?? []).filter(
			(notice) =>
				h.props.shows === "all" ||
				notice.reason === (h.props.shows === "mentions" ? "mention" : "assigned"),
		)
		const { shows } = h.props
		const failed = AsyncResult.isFailure(h.queries.inbox) && inbox === undefined
		const prefix = prefixShown(h.queries.me)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		return Page(
			h,
			{
				trail: [
					{ label: "Inbox", href: inboxHref("all") },
					...(h.props.shows === "all"
						? []
						: [
								{
									label: { mentions: "Mentions", assigned: "Assigned", approvals: "Approvals" }[
										h.props.shows
									],
								},
							]),
				],
			},
			h.div
				.attrs(sx(styles.body))
				.onMount(ListPageKeys())
				.children(
					h.props.shows === "all" &&
						ApprovalCards(h, { key: "approvals", props: { whenNone: null } }),
					shows === "approvals"
						? ApprovalCards(h, {
								key: "approvals",
								props: {
									whenNone:
										"Nothing waits for a yes. A command a bot sends that is too big to run by itself shows here.",
								},
							})
						: failed
							? NotLoaded(h, { key: "inbox-failed", props: { what: "your inbox" } })
							: Inbox(h, {
									key: "inbox",
									props: {
										label: "Inbox",
										// what automations told them goes in among the rest, newest first, under All
										items: [
											...shown.map((notice) => rowOf(notice, prefix, actors, shows)),
											...(shows === "all" ? (inbox?.automations ?? []).map(automationRowOf) : []),
										].toSorted((one, other) => other.at.localeCompare(one.at)),
										current: h.props.open,
										// the shell's shared time; before its first reading the list goes without
										...(now === null ? {} : { now: new Date(now).toISOString() }),
										loading: inbox === undefined,
										preview: "two-lines",
									},
									onEmit: only({
										RequestedOpen: ({ item }) => InboxPageMessage.Opened({ item }),
										RequestedRead: ({ items, read }) => InboxPageMessage.Read({ items, read }),
										RequestedDone: ({ item }) => InboxPageMessage.Done({ item }),
									}),
									slots: {
										// the same empty state every section shows: a drawing, what isn't here, what will be
										empty: EmptyState(h, {
											title: "Nothing needs you",
											hint: "Mentions, assignments and replies on what you follow show here.",
											art: "tray",
											density: "comfortable",
											placement: "page",
										}),
									},
								}),
				),
		)
	},
})
