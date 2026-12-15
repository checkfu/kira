import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { isNoticeReason, isSubjectType } from "@kira/board/Notices"
import type { InboxNotice } from "@kira/board/Notices"
import { ROW_CARDS_A_READ } from "@kira/board/DataTables"
import type { RowCard } from "@kira/board/DataTables"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	actorsOf,
	ApprovalsOf,
	Bots,
	BotNames,
	Channels,
	CONTACTS_A_READ,
	Contacts,
	GetMe,
	InboxOf,
	MarkNotice,
	People,
	prefixShown,
	nameOf,
	RowCardsOf,
	settledAs,
} from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { channelTitle } from "./Chat.ts"
import { ApprovalCards } from "./ApprovalCards.ts"
import { atMessage, automationHref, codeSessionHref, inboxHref, noticeHref } from "./routes.ts"
import type { InboxShows } from "./routes.ts"
import { STATUSES, statusLabel } from "./Issue.ts"
import { PROJECT_STATUSES, projectStatusLabel } from "./Project.ts"
import type { Actor } from "./Issue.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Inbox } from "./ui/uicontext/components/Inbox.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"

import { saidIn } from "./Mentions.ts"
import type { InboxItem, InboxProps } from "./ui/uicontext/components/Inbox.core.ts"
import type { Actor as InboxActor } from "./ui/uicontext/components/domain/Actor.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

/**
 * What each tab says while it lists nothing: one shape for all four (the kit's EmptyState, its
 * drawing, centred on the page), in words of its own.
 */
const EMPTY: Record<
	"all" | "mentions" | "assigned" | "approvals",
	{ readonly title: string; readonly hint: string }
> = {
	all: {
		title: "Nothing needs you",
		hint: "Mentions, assignments and replies on what you follow show here.",
	},
	mentions: {
		title: "No mentions",
		hint: "When someone names you with @ in an issue, a doc or a chat, it shows here.",
	},
	assigned: {
		title: "Nothing assigned to you",
		hint: "An issue someone gives you shows here.",
	},
	approvals: {
		title: "Nothing waits for approval",
		hint: "A command a bot sends that is too big to run by itself shows here. A coding session that asks first waits in Code, under Needs you.",
	},
}

const emptyState = <M>(h: Html.H<M>, shows: keyof typeof EMPTY) =>
	EmptyState(h, { ...EMPTY[shows], art: "tray", density: "comfortable", placement: "page" })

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
	// the cards are rows of the list under them, inset as its rows are: the list's own padding here,
	// a row's inside the card (Approval's `row`), so their words start where the notices' do
	cards: { paddingInline: space.xs },
})

/**
 * How many are new, after a row's words: " · 2 new" while the notice is unread and more than one
 * thing happened; nothing once it is read. The board keeps counting what happened there; "new"
 * is what the person has not read.
 */
export const newCount = (notice: Pick<InboxNotice, "count" | "state">) =>
	notice.state === "unread" && notice.count > 1 ? ` · ${notice.count} new` : ""

/**
 * Where a status change took an issue or a project, by the status's own name: the board says the status it was
 * given as the change's words. Undefined for any other notice, and from a board before it.
 */
const movedTo = (notice: Pick<InboxNotice, "subjectType" | "reason" | "latest" | "excerpt">) => {
	if ((notice.latest ?? notice.reason) !== "status") {
		return undefined
	}
	const issue = STATUSES.find((each) => each === notice.excerpt)
	const project = PROJECT_STATUSES.find((each) => each === notice.excerpt)
	return notice.subjectType === "issue" && issue !== undefined
		? statusLabel[issue]
		: notice.subjectType === "project" && project !== undefined
			? projectStatusLabel[project]
			: undefined
}

/** What happened, in the words a row says it: "Ada mentioned you". */
export const whatHappened = (notice: InboxNotice, who: string) => {
	const more = newCount(notice)
	const via = notice.via === null ? "" : ` via ${notice.via}`
	const to = movedTo(notice)
	const said = {
		mention: `${who}${via} mentioned you`,
		// said in a direct conversation: to the people in it, so to you
		direct: `${who}${via} wrote to you`,
		assigned: `${who}${via} assigned it to you`,
		regressed: "It came back after it was resolved",
		automation_off: "It turned itself off",
		triggers_dropped: "It let triggers go",
		bot_said: `${who} answered on its own`,
		// a session says what happened in Kira's own words, not a person's: a browser notice may too
		session: notice.excerpt ?? "It changed how it stands",
		lead: `${who}${via} finished the last open issue`,
		update: `${who}${via} posted an update`,
		status: to === undefined ? `${who}${via} changed its status` : `${who}${via} moved it to ${to}`,
		suggested: `${who}${via} suggested changes`,
		unassigned:
			notice.subjectType === "issue"
				? `${who}${via} removed its assignee from the workspace`
				: `${who}${via} removed its lead from the workspace`,
		reply: `${who}${via} replied`,
	}
	// a reason added since this page was loaded: said in general words
	// the words go with who did the latest; a server from before says only the strongest reason
	const reason = notice.latest ?? notice.reason
	return `${isNoticeReason(reason) ? said[reason] : `${who}${via} did something there`}${more}`
}

/**
 * Whether a tab lists a notice: Everything lists all; Mentions and Assigned each list a notice
 * any of whose reasons is theirs. A server from before names the strongest reason only.
 */
export const inTab = (
	shows: "all" | "mentions" | "assigned" | "approvals",
	notice: Pick<InboxNotice, "reason" | "reasons">,
) => {
	const reason = shows === "mentions" ? "mention" : "assigned"
	return shows === "all" || notice.reasons.includes(reason) || notice.reason === reason
}

/**
 * Who did what a row says, as the list draws them before it: a person by their face; an
 * automation, a bot or a coding session telling in its own words by its mark.
 */
const actorOf = (notice: InboxNotice, actors: ReadonlyArray<Actor>): InboxActor => {
	const kind =
		notice.subjectType === "automation"
			? "routine"
			: notice.subjectType === "bot"
				? "agent"
				: notice.subjectType === "code_session"
					? "system"
					: "person"
	return { id: notice.by, name: nameOf(actors, notice.by), kind }
}

/** A notice as an inbox row: its subject, what happened, and a link to it. */
const rowOf = (
	notice: InboxNotice,
	prefix: string,
	actors: ReadonlyArray<Actor>,
	shows: InboxShows,
	rows: ReadonlyArray<RowCard>,
): InboxItem => {
	const issue = notice.subjectType === "issue" && notice.number !== null
	// a table's row is named by its row, its table beside it as an issue's key is; until its card
	// is read, by its table
	const row =
		notice.subjectType === "row" ? rows.find((card) => card.id === notice.subject) : undefined
	const via = notice.via === null ? null : nameOf(actors, notice.via)
	// an automation, a bot doing what it does on its own, or a coding session tells in its own words
	const told =
		(notice.subjectType === "automation" ||
			notice.subjectType === "bot" ||
			notice.subjectType === "code_session") &&
		notice.excerpt !== null
	return {
		id: String(notice.id),
		title: row === undefined ? notice.title : row.name === "" ? "Untitled row" : row.name,
		// an automation says why outright: "It turned itself off: 3 runs in a row failed."
		...(told
			? { summary: `${notice.excerpt}${newCount(notice)}` }
			: {
					summary: whatHappened({ ...notice, via }, nameOf(actors, notice.by)),
					// a status's word is said in the summary, by its name
					...(notice.excerpt === null || movedTo(notice) !== undefined
						? {}
						: { detail: saidIn(notice.excerpt, actors) }),
				}),
		...(issue ? { prefix: `${prefix}-${notice.number}` } : {}),
		actor: actorOf(notice, actors),
		...(row === undefined ? {} : { prefix: row.tableTitle }),
		// it opens beside the inbox, at the message behind it; the panel links to its own page. A kind
		// of subject added since this page was loaded opens where the server says.
		href:
			notice.subjectType === "automation"
				? automationHref(notice.subject)
				: notice.subjectType === "code_session"
					? codeSessionHref(notice.subject)
					: notice.subjectType === "bot" && notice.path !== null
						? notice.path
						: !isSubjectType(notice.subjectType) && notice.path !== null
							? notice.path
							: `${noticeHref(shows, String(notice.id))}${atMessage(notice.message)}`,
		at: new Date(notice.at).toISOString(),
		read: notice.state !== "unread",
	}
}

const InboxPageMessage = UiSchema.TaggedEnum({
	Opened: { item: Schema.String },
	/**
	 * walked to by j or k while a notice is open beside the list: it opens in that one's place at
	 * `href`, and is read as a click on it reads it
	 */
	Walked: { item: Schema.String, href: Schema.String },
	Followed: {},
	Read: { items: Schema.Array(Schema.String), read: Schema.Boolean },
	/** done, with what it was before and what it is called: what Undo needs and what its bar says */
	Done: { item: Schema.String, was: Schema.Literals(["read", "unread"]), title: Schema.String },
	/** the bar's Undo (or Z), for the notice the bar names */
	Undone: { item: Schema.String },
	Marked: { reason: Schema.NullOr(Schema.String) },
})

/**
 * The last notice marked done on this visit, kept so it can be brought back as it was: one tap
 * takes a notice out of the list, and nothing else in the app lists a done one.
 */
const LastDone = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Done", {
		item: Schema.String,
		was: Schema.Literals(["read", "unread"]),
		title: Schema.String,
	}),
])

/**
 * What this app's inbox turns on, in one place: its page gives the list exactly this, and the keys
 * sheet reads the same value, so a tool turned on here (choices to snooze until, say) shows its key
 * in the sheet without anyone remembering to add it.
 */
export const INBOX_SETUP: Pick<InboxProps, "label" | "preview" | "tools" | "snoozeChoices"> & {
	readonly undoes?: boolean
} = { label: "Inbox", preview: "two-lines", undoes: true }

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
	model: Schema.Struct({ last: LastDone }),
	message: InboxPageMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		// the people outside the team, by name: who wrote what an import brought in
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
		// a direct conversation is named by who else is in it, never by its stored title
		channels: { query: Channels, args: () => ({}) },
		// the cards above the list: while any waits, the inbox is not empty
		approvals: { query: ApprovalsOf, args: () => ({}) },
		// the rows its notices are about, by their names: a notice says only its row's table
		rows: {
			query: RowCardsOf,
			args: ({ queries }) => {
				const ids = [
					...new Set(
						Option.getOrUndefined(AsyncResult.value(queries.inbox))
							?.entries.filter((entry) => entry.subjectType === "row")
							.map((entry) => entry.subject),
					),
				].toSorted()
				return ids.length === 0 ? undefined : { ids: ids.slice(0, ROW_CARDS_A_READ) }
			},
		},
	},
}).make({
	init: () => ({ last: { _tag: "None" as const } }),
	update: ($, message) => {
		const marked = settledAs((reason) => InboxPageMessage.Marked({ reason }))
		const mark = (item: string, state: "read" | "unread" | "done") =>
			MarkNotice.make({ id: Number(item), state }).pipe(marked)
		return InboxPageMessage.match(message, {
			// the row is a link: the page it names opens on its own
			Opened: ({ item }) => $.run(mark(item, "read")),
			Walked: ({ item, href }) =>
				$.run(
					FollowLink.make({ href }).pipe(Command.as(InboxPageMessage.Followed())),
					mark(item, "read"),
				),
			Followed: () => $.model,
			Read: ({ items, read }) => {
				const [first, ...rest] = items.map((item) => mark(item, read ? "read" : "unread"))
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			// a second done replaces the first: the bar offers back the last one only
			Done: ({ item, was, title }) =>
				$.set({ last: { _tag: "Done", item, was, title } }).run(mark(item, "done")),
			// only the notice the bar names; asked for another (a bar that has since changed), nothing
			Undone: ({ item }) => {
				const { last } = $.model
				return last._tag === "Done" && last.item === item
					? $.set({ last: { _tag: "None" } }).run(mark(item, last.was))
					: $.model
			},
			Marked: ({ reason }) =>
				reason === null
					? $.model
					: $.send(ToastProvider, showToast({ id: "inbox", title: reason, variant: "danger" })),
		})
	},
	head: () => [Head.title("Inbox")],
	view: (h, model) => {
		const now = nowOf(h)
		const inbox = Option.getOrUndefined(AsyncResult.value(h.queries.inbox))
		const shown = (inbox?.entries ?? []).filter((notice) => inTab(h.props.shows, notice))
		const { shows } = h.props
		const failed = AsyncResult.isFailure(h.queries.inbox) && inbox === undefined
		const prefix = prefixShown(h.queries.me)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts)
		const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => [])
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? null
		// the one place the empty words are chosen: only when this tab lists no card either. All draws
		// the cards above its list; before they are read, a card may yet come, so nothing is said.
		const cardsAbove =
			shows === "all" &&
			(AsyncResult.isInitial(h.queries.approvals) ||
				Option.getOrElse(AsyncResult.value(h.queries.approvals), () => []).some(
					(approval) => approval.state === "asked",
				))
		// Approvals with none asked, once read: its empty state, as every tab's
		const noneWaits = Option.match(AsyncResult.value(h.queries.approvals), {
			onNone: () => false,
			onSome: (approvals) => approvals.every((approval) => approval.state !== "asked"),
		})
		const rowCards = Option.getOrElse(AsyncResult.value(h.queries.rows), () => [])
		const titled = (notice: InboxNotice): InboxNotice =>
			notice.subjectType === "channel"
				? {
						...notice,
						title: channelTitle({ id: notice.subject, title: notice.title }, channels, me, actors),
					}
				: notice
		// the held commands' view draws no notice rows: rows are only ever of the three notice lists
		const listed: InboxShows = shows === "approvals" ? "all" : shows
		const items = shown.map((notice) => rowOf(titled(notice), prefix, actors, listed, rowCards))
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
			h.div.attrs(sx(styles.body)).children(
				h.props.shows === "all" &&
					h.div
						.attrs(sx(styles.cards))
						.children(ApprovalCards(h, { key: "approvals", props: { whenNone: null } })),
				shows === "approvals"
					? noneWaits
						? emptyState(h, "approvals")
						: h.div
								.attrs(sx(styles.cards))
								.children(ApprovalCards(h, { key: "approvals", props: { whenNone: null } }))
					: failed
						? NotLoaded(h, { key: "inbox-failed", props: { what: "your inbox" } })
						: Inbox(h, {
								key: "inbox",
								props: {
									...INBOX_SETUP,
									// the page's list: j and k reach it from anywhere on the page
									pageKeys: true,
									items,
									current: h.props.open,
									// with cards above, a list with no row says nothing: the cards are what needs you
									...(cardsAbove ? { empty: "" } : {}),
									// the shell's shared time; before its first reading the list goes without
									...(now === null ? {} : { now: new Date(now).toISOString() }),
									loading: inbox === undefined,
									undo:
										model.last._tag === "Done"
											? { id: model.last.item, text: `Done: ${model.last.title}` }
											: null,
								},
								onEmit: only({
									RequestedOpen: ({ item }) => InboxPageMessage.Opened({ item }),
									// only a notice that opens beside the list, in the open one's place: one that
									// opens on a page of its own (an automation, a session) is not walked into
									RequestedFollow: ({ item }) => {
										const href = items.find((row) => row.id === item)?.href
										return href === undefined || !href.startsWith(noticeHref(shows, item))
											? undefined
											: InboxPageMessage.Walked({ item, href })
									},
									RequestedRead: ({ items, read }) => InboxPageMessage.Read({ items, read }),
									RequestedDone: ({ item }) => {
										const notice = shown.find((entry) => String(entry.id) === item)
										return InboxPageMessage.Done({
											item,
											was: notice?.state === "unread" ? "unread" : "read",
											title: notice === undefined ? "a notice" : titled(notice).title,
										})
									},
									RequestedUndo: ({ id }) => InboxPageMessage.Undone({ item: id }),
								}),
								slots: cardsAbove
									? {}
									: {
											// the same empty state every section shows: a drawing, what isn't here, what will be
											empty: emptyState(h, shows),
										},
							}),
			),
		)
	},
})
