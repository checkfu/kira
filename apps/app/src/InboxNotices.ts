import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { INBOX_NEXT, inboxNextHref } from "./EmptyNext.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { isNoticeReason, isSubjectType, toldByBots } from "@kira/board/Notices"
import type { InboxNotice } from "@kira/board/Notices"
import { askedTogether, groupOf, waitingIn } from "@kira/board/ApprovalGroups"
import type { Waiting } from "@kira/board/ApprovalGroups"
import { ROW_CARDS_A_READ } from "@kira/board/DataTables"
import type { RowCard } from "@kira/board/DataTables"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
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
import {
	closeToast,
	onToastAction,
	showToast,
	ToastProvider,
} from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { HeldCall } from "@kira/wire/BotApi"
import { ReadBotAsks } from "./bots/Asks.ts"
import { BOT_WAITS, botAskRows, isBotAskRow, waitingOn } from "./InboxBots.ts"
import { snoozeChoicesAt } from "./InboxSnooze.ts"
import { ConnectionsOf } from "./kira/Connections.ts"
import { channelTitle } from "./Chat.ts"
import { askerOf, saidOf, theirsAlone } from "./ApprovalCards.ts"
import {
	approvalHref,
	atMessage,
	automationHref,
	codeSessionHref,
	inboxHref,
	noticeHref,
} from "./routes.ts"
import type { InboxList, InboxOpen, InboxShows } from "./routes.ts"
import { STATUSES, statusLabel } from "./Issue.ts"
import { PROJECT_STATUSES, projectStatusLabel } from "./Project.ts"
import type { Actor } from "./Issue.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { Inbox } from "./ui/uicontext/components/Inbox.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"

import { saidIn } from "./Mentions.ts"
import type { InboxItem, InboxProps } from "./ui/uicontext/components/Inbox.core.ts"
import type { Actor as InboxActor } from "./ui/uicontext/components/domain/Actor.ts"
import { failedToast } from "./Toasts.ts"

/**
 * What each tab says while it lists nothing: one shape for all four (the kit's EmptyState, its
 * drawing, centred on the page), in words of its own.
 */
const EMPTY: Record<
	"all" | "mentions" | "assigned" | "bots" | "approvals",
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
	bots: {
		title: "Nothing from your bots",
		hint: "What a bot of yours tells you, or a coding session of yours comes to rest on, shows here.",
	},
	approvals: {
		title: "Nothing waits for approval",
		hint: "A command a bot sends that is too big to run by itself shows here. A coding session that asks first waits in Code, under Needs you.",
	},
}

/** What the inbox says where a list would be, or beside one that lists nothing. */
export const emptyState = <M>(h: Html.H<M>, shows: keyof typeof EMPTY) =>
	EmptyState(h, {
		...EMPTY[shows],
		art: "tray",
		density: "comfortable",
		placement: "page",
		// what lands here begins in an issue; an approval begins in a bot, not in one
		...(shows === "approvals"
			? {}
			: {
					actions: ButtonLink(h, inboxNextHref(), { size: "sm" }).children(INBOX_NEXT),
				}),
	})

/** Each list by name, in the filter menu's order: All is the inbox itself. */
const LISTS: ReadonlyArray<{ readonly list: InboxList; readonly name: string }> = [
	{ list: "all", name: "All" },
	{ list: "mentions", name: "Mentions" },
	{ list: "assigned", name: "Assigned" },
	{ list: "bots", name: "Bots" },
	{ list: "approvals", name: "Approvals" },
]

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
		added: `${who}${via} added you to it`,
		taken_off: `${who}${via} took you off it`,
		regressed: "It came back after it was resolved",
		automation_off: "It turned itself off",
		automation_offered: "You are asked to take it over",
		automation_taken: "Someone took it over from you",
		triggers_dropped: "It let triggers go",
		run_failed: "One of its runs failed",
		run_over_budget: "One of its runs went over its budget",
		run_waiting_long: "One of its runs still waits for your yes",
		run_done: "One of its runs is done",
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
	const latest = isNoticeReason(reason) ? said[reason] : `${who}${via} did something there`
	// a row that folds a mention in with other things says so first: it is the one a person must not miss
	const mentioned =
		reason !== "mention" && notice.state === "unread" && notice.reasons.includes("mention")
	return `${mentioned ? `You were mentioned · ${latest}` : latest}${more}`
}

/**
 * Whether a tab lists a notice: Everything lists all; Mentions and Assigned each list a notice
 * any of whose reasons is theirs. A server from before names the strongest reason only.
 */
export const inTab = (
	shows: "all" | "mentions" | "assigned" | "bots" | "approvals",
	notice: Pick<InboxNotice, "reason" | "reasons" | "subjectType">,
) => {
	if (shows === "bots") {
		return toldByBots(notice.subjectType)
	}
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
		...(notice.snoozedUntil === null
			? {}
			: { snoozedUntil: new Date(notice.snoozedUntil).toISOString() }),
		actor: actorOf(notice, actors),
		...(row === undefined ? {} : { prefix: row.tableTitle }),
		// it opens beside the inbox, at the message behind it; the panel links to its own page. A kind
		// of subject added since this page was loaded opens where the server says.
		href:
			notice.subjectType === "automation"
				? // the run it is about, when it is about one
					(notice.path ?? automationHref(notice.subject))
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

/** The row a held command has in the list: no notice has such an id, which is a number. */
const APPROVAL_ROW = "approval:"
const approvalRow = (id: string) => `${APPROVAL_ROW}${id}`

/** The row of what is open beside the list, by the list's own ids. */
export const openRow = (open: InboxOpen): string | null =>
	open._tag === "None" ? null : open._tag === "Approval" ? approvalRow(open.id) : open.id

/**
 * What a bot sent that waits for a yes, as an inbox row: what is asked, who asks, and a link to it
 * in full, where it is answered. Many requests for the same kind of thing are one row. It leaves
 * when it is answered, never by being read or done with.
 */
const heldRow = (
	{ id, approvals }: Waiting,
	actors: ReadonlyArray<Actor>,
	me: string | null,
	shows: "all" | "approvals",
): InboxItem => {
	const [approval] = approvals
	const client = approval.client ?? nameOf(actors, approval.bot)
	const many = approvals.length
	return {
		id: approvalRow(id),
		title: many === 1 ? saidOf(approval).title : askedTogether(approvals),
		summary: `Asked by ${askerOf(approval, actors)}${many === 1 ? "" : `, in ${many} requests`}`,
		actor: { id: approval.bot, name: client, kind: "agent" },
		href: approvalHref(shows, id),
		at: new Date(approval.askedAt).toISOString(),
		read: false,
		fixed: true,
		needsYou: !theirsAlone(approval) || approval.for === me,
	}
}

/** What opens once the open notice is done with: a notice, read as it opens, or a held command. */
const Next = Schema.Union([
	Schema.TaggedStruct("Notice", { item: Schema.String, href: Schema.String }),
	Schema.TaggedStruct("Approval", { href: Schema.String }),
])

const InboxNoticesMessage = UiSchema.TaggedEnum({
	Opened: { item: Schema.String },
	/**
	 * walked to by j or k while a notice is open beside the list: it opens in that one's place at
	 * `href`, and is read as a click on it reads it
	 */
	Walked: { item: Schema.String, href: Schema.String },
	/** walked to by j or k, a held command: it opens, and stays until it is answered */
	WalkedToApproval: { href: Schema.String },
	/** a list picked in the filter menu: its own address opens */
	PickedList: { list: Schema.Literals(["all", "mentions", "assigned", "bots", "approvals"]) },
	Read: { items: Schema.Array(Schema.String), read: Schema.Boolean },
	/** done, with what it was before and what it is called: what Undo needs and what its bar says */
	Done: {
		item: Schema.String,
		was: Schema.Literals(["read", "unread"]),
		title: Schema.String,
		/** put to sleep until this time (ms) rather than done, called by these words: Undo wakes it */
		sleeps: Schema.optional(Schema.Struct({ until: Schema.Int, said: Schema.String })),
		/** the open notice was done with: where it was open, and what opens in its place */
		from: Schema.NullOr(Schema.Struct({ href: Schema.String, next: Schema.NullOr(Next) })),
	},
	/** a snoozed notice woken by hand: it is back in the list, unread */
	Woken: { item: Schema.String },
	/** the bar's Undo (or Z), for the notice the bar names */
	Undone: { item: Schema.String },
	/** conversations of bots that wait on their person, each as it stood when it was last read */
	Asking: { chats: Schema.Array(Schema.String) },
	/** what a conversation that waits asks first: nothing where the host holds no call now */
	Wanted: { chat: Schema.String, ask: Schema.NullOr(HeldCall) },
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
		/** where it was open beside the list, for Undo to open it again; null when it was not */
		href: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** set when it was put to sleep rather than done: the choice's words, for what the bar says */
		slept: Schema.optional(Schema.String),
	}),
])

/**
 * What this app's inbox turns on, in one place: its page gives the list exactly this, and the keys
 * sheet reads the same value, so a tool turned on here (choices to snooze until, say) shows its key
 * in the sheet without anyone remembering to add it.
 */
export const INBOX_SETUP: Pick<
	InboxProps,
	"label" | "placement" | "arrange" | "tools" | "snoozeChoices"
> & { readonly undoes?: boolean } = {
	label: "Inbox",
	placement: "side",
	arrange: true,
	// the choices are times to come, so the page gives its own as it draws; these say a notice can sleep
	snoozeChoices: snoozeChoicesAt(0),
	undoes: true,
}

/** The notice of a Done, one at a time: a new Done replaces it, and its time starts again. */
const DONE_TOAST = "inbox:done"
/** What a press of Undo on that notice sends, with the notice it brings back. */
const UNDO_DONE = "inbox:undo-done"
/** How long it stays, as long as the pointer or focus is not on it. */
const DONE_TOAST_TIME = 6000

/** What a notice marked done, or put to sleep, says, with Undo: the list never holds space for it. */
const doneToast = (item: string, title: string, slept?: string) =>
	({
		id: DONE_TOAST,
		title:
			slept === undefined ? `Done: ${title}` : `Snoozed until ${slept.toLowerCase()}: ${title}`,
		timeout: DONE_TOAST_TIME,
		action: { label: "Undo", event: UNDO_DONE, detail: [item] },
	}) as const

const follow = (href: string) => FollowLink.make({ href }).pipe(Command.asNoop)

/**
 * The signed-in person's inbox as a list: what needs them, newest first, under a heading with its
 * filter. On a wide frame it is the sidebar, beside the page that shows the open notice
 * (InboxPage.ts); on a phone it is the page. Opening a row shows its record and marks it read; done
 * takes it out until something new happens there.
 */
export const InboxNotices = Html.component({
	name: "InboxNotices",
	// the shell's clock: this screen says how long ago things were
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		shows: Schema.Literals(["all", "mentions", "assigned", "bots", "approvals"]),
		open: Schema.NullOr(Schema.String),
		/**
		 * "beside": in the sidebar, where the page beside it says what an inbox with nothing in it has
		 * to say. "alone", the default: the whole page, which says it here.
		 */
		stands: Schema.optional(Schema.Literals(["beside", "alone"])),
	}),
	model: Schema.Struct({
		last: LastDone,
		/** what each waiting conversation asks first, as it was last read; a row says it while it waits */
		wants: Schema.Record(Schema.String, Schema.NullOr(HeldCall)).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
	}),
	message: InboxNoticesMessage,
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
		// the bots' conversations that wait on a yes: a row each, read on every page that lists them
		...BOT_WAITS,
		// where each connected tool's call would go, for saying what a call wants
		connections: { query: ConnectionsOf, args: () => ({}) },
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
	init: () => ({ last: { _tag: "None" as const }, wants: {} }),
	subscriptions: ($) => {
		const chats = Option.getOrUndefined(AsyncResult.value($.queries.chats))
		const groups = Option.getOrUndefined(AsyncResult.value($.queries.groups))?.groups ?? []
		const bots = [$.queries.hosted, $.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		return [
			// Undo on the notice of a Done does what z does: take back the last one
			onToastAction(UNDO_DONE, ([item]) =>
				item === undefined ? undefined : InboxNoticesMessage.Undone({ item }),
			),
			// each conversation that waits is asked what it waits on, once as it comes to wait and again
			// whenever it is moved on (a call answered, another held)
			chats !== undefined &&
				Subscription.make(
					"bot-asks",
					waitingOn(bots, chats, groups).map(({ chat, at }) => `${chat}:${at}`),
					(waiting: ReadonlyArray<string>) =>
						Stream.make(
							InboxNoticesMessage.Asking({
								chats: waiting.map((each) => each.split(":")[0] ?? each),
							}),
						),
				),
		]
	},
	update: ($, message) => {
		const marked = settledAs((reason) => InboxNoticesMessage.Marked({ reason }))
		const mark = (item: string, state: "read" | "unread" | "done", until?: number | null) =>
			MarkNotice.make({
				id: Number(item),
				state,
				...(until === undefined ? {} : { until }),
			}).pipe(marked)
		return InboxNoticesMessage.match(message, {
			// the row is a link: the page it names opens on its own
			Opened: ({ item }) => $.run(mark(item, "read")),
			Walked: ({ item, href }) => $.run(follow(href), mark(item, "read")),
			WalkedToApproval: ({ href }) => $.run(follow(href)),
			PickedList: ({ list }) => $.run(follow(inboxHref(list))),
			Read: ({ items, read }) => {
				const [first, ...rest] = items.map((item) => mark(item, read ? "read" : "unread"))
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			// a second done replaces the first: the bar offers back the last one only
			Done: ({ item, was, title, from, sleeps }) => {
				const done = $.evolve({
					last: {
						_tag: "Done",
						item,
						was,
						title,
						href: from?.href ?? null,
						...(sleeps === undefined ? {} : { slept: sleeps.said }),
					},
				})
					.send(ToastProvider, showToast(doneToast(item, title, sleeps?.said)))
					// asleep, it keeps as it was: read stays read, and it comes back as new when it wakes
					.run(sleeps === undefined ? mark(item, "done") : mark(item, was, sleeps.until))
				if (from === null) {
					return done
				}
				// done with the one that is open: the next one that needs something opens in its place,
				// or, with none left, the list's own page
				const { next } = from
				const opened = done.run(follow(next?.href ?? inboxHref($.props.shows)))
				return next?._tag === "Notice" ? opened.run(mark(next.item, "read")) : opened
			},
			Woken: ({ item }) => $.run(mark(item, "unread", null)),
			// only the notice the bar names; asked for another (a bar that has since changed), nothing
			Undone: ({ item }) => {
				const { last } = $.model
				if (last._tag !== "Done" || last.item !== item) {
					return $.model
				}
				// taken back by the notice's Undo or by z: the notice that offered it goes
				const back = $.evolve({ last: { _tag: "None" } })
					.send(ToastProvider, closeToast(DONE_TOAST))
					// a sleep taken back wakes it, as it was
					.run(mark(item, last.was, last.slept === undefined ? undefined : null))
				return last.href === null ? back : back.run(follow(last.href))
			},
			Asking: ({ chats }) => {
				const [first, ...rest] = chats.map((chat) =>
					ReadBotAsks.make({ id: chat }).pipe(
						Command.match({
							onSuccess: ({ asks }) => InboxNoticesMessage.Wanted({ chat, ask: asks[0] ?? null }),
							// one that could not be read is a row that says only that it needs them
							onFailure: () => Component.noop,
						}),
					),
				)
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			Wanted: ({ chat, ask }) => $.evolve({ wants: { ...$.model.wants, [chat]: ask } }),
			Marked: ({ reason }) =>
				reason === null ? $.model : $.send(ToastProvider, failedToast("inbox", reason)),
		})
	},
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
		const held = Option.getOrUndefined(AsyncResult.value(h.queries.approvals))
		const waiting = waitingIn(held ?? [])
		// the bots' conversations held on a call: a row each, saying what its bot wants first
		const bots = [h.queries.hosted, h.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		const botChats = Option.getOrUndefined(AsyncResult.value(h.queries.chats))
		const askRows = botAskRows(
			waitingOn(
				bots,
				botChats ?? [],
				Option.getOrUndefined(AsyncResult.value(h.queries.groups))?.groups ?? [],
			),
			model.wants,
			Option.getOrElse(AsyncResult.value(h.queries.connections), () => []),
		)
		// what is open is one request, or a group of them by its own address, which may be down to one
		const current =
			waiting
				.filter(({ id, approvals }) =>
					[id, ...approvals.flatMap((each) => [each.id, groupOf(each)])].some(
						(each) => each !== undefined && approvalRow(each) === h.props.open,
					),
				)
				.map(({ id }) => approvalRow(id))
				.at(0) ?? h.props.open
		const rowCards = Option.getOrElse(AsyncResult.value(h.queries.rows), () => [])
		const titled = (notice: InboxNotice): InboxNotice =>
			notice.subjectType === "channel"
				? {
						...notice,
						title: channelTitle({ id: notice.subject, title: notice.title }, channels, me, actors),
					}
				: notice
		// the held commands' list draws no notice rows: those are only ever of the three notice lists
		const listed: InboxShows = shows === "approvals" ? "all" : shows
		const items = [
			// what waits for a yes first, the one that has waited longest on top
			...(shows === "all" || shows === "approvals"
				? [...waiting.map((each) => heldRow(each, actors, me, shows)), ...askRows]
				: []),
			...(shows === "approvals"
				? []
				: shown.map((notice) => rowOf(titled(notice), prefix, actors, listed, rowCards))),
		]
		const hrefOf = (item: string) => items.find((row) => row.id === item)?.href
		/** The first of these rows that opens beside the list: a held command, or a notice. */
		const nextOf = (rows: ReadonlyArray<string>): typeof Next.Type | null => {
			for (const item of rows) {
				const href = hrefOf(item)
				if (href !== undefined && item.startsWith(APPROVAL_ROW)) {
					return { _tag: "Approval", href }
				}
				if (href?.startsWith(noticeHref(listed, item)) === true) {
					return { _tag: "Notice", item, href }
				}
			}
			return null
		}
		// how many of each the filter menu offers, as the list's own address counts them
		const counts: Record<InboxList, number> = {
			all: (inbox?.unread.all ?? 0) + waiting.length + askRows.length,
			mentions: inbox?.unread.mention ?? 0,
			assigned: inbox?.unread.assigned ?? 0,
			bots: inbox?.unread.bots ?? 0,
			approvals: waiting.length + askRows.length,
		}
		// beside the open page, that page has the empty words: the column leaves them to it
		const silent = h.props.stands === "beside"
		// the empty words wait for what the list holds to be read: until then something may yet come
		const reading =
			(shows !== "approvals" && inbox === undefined) ||
			((shows === "all" || shows === "approvals") &&
				(AsyncResult.isInitial(h.queries.approvals) || (bots.length > 0 && botChats === undefined)))
		if (failed && shows !== "approvals") {
			return NotLoaded(h, { key: "inbox-failed", props: { what: "your inbox" } })
		}
		return Inbox(h, {
			key: "inbox",
			props: {
				...INBOX_SETUP,
				...(now === null ? {} : { snoozeChoices: snoozeChoicesAt(now) }),
				...(shows === "all"
					? {}
					: { heading: LISTS.find(({ list }) => list === shows)?.name ?? "Inbox" }),
				// the page's list: j and k reach it from anywhere on the page
				pageKeys: true,
				items,
				current,
				...(silent ? { empty: "" } : {}),
				// the shell's shared time; before its first reading the list goes without
				...(now === null ? {} : { now: new Date(now).toISOString() }),
				loading: reading,
				undo:
					model.last._tag === "Done"
						? { id: model.last.item, text: `Done: ${model.last.title}` }
						: null,
			},
			onEmit: only({
				// a held command or a conversation that waits is not read by being opened: its answer is what takes it away
				RequestedOpen: ({ item }) =>
					item.startsWith(APPROVAL_ROW) || isBotAskRow(item)
						? undefined
						: InboxNoticesMessage.Opened({ item }),
				// only a notice that opens beside the list, in the open one's place: one that
				// opens on a page of its own (an automation, a session) is not walked into
				RequestedFollow: ({ item }) => {
					const to = nextOf([item])
					return to === null
						? undefined
						: to._tag === "Approval"
							? InboxNoticesMessage.WalkedToApproval({ href: to.href })
							: InboxNoticesMessage.Walked({ item: to.item, href: to.href })
				},
				RequestedRead: ({ items, read }) => InboxNoticesMessage.Read({ items, read }),
				RequestedDone: ({ item, onward }) => {
					const href = h.props.open === item ? hrefOf(item) : undefined
					const notice = shown.find((entry) => String(entry.id) === item)
					return InboxNoticesMessage.Done({
						item,
						was: notice?.state === "unread" ? "unread" : "read",
						title: notice === undefined ? "a notice" : titled(notice).title,
						from: href === undefined ? null : { href, next: nextOf(onward) },
					})
				},
				RequestedSnooze: ({ item, until }) => {
					const notice = shown.find((entry) => String(entry.id) === item)
					const title = notice === undefined ? "a notice" : titled(notice).title
					// asked to sleep: Done's own way out of the list, with what it was and how to wake it
					if (until !== null && now !== null) {
						const choice = snoozeChoicesAt(now).find((each) => each.until === until)
						return InboxNoticesMessage.Done({
							item,
							was: notice?.state === "unread" ? "unread" : "read",
							title,
							sleeps: { until: new Date(until).getTime(), said: choice?.label ?? "later" },
							from: null,
						})
					}
					return InboxNoticesMessage.Woken({ item })
				},
				RequestedUndo: ({ id }) => InboxNoticesMessage.Undone({ item: id }),
			}),
			slots: {
				trailing: Menu(h, {
					key: "lists",
					props: {
						label: "Filter",
						iconOnly: true,
						icon: "funnel",
						emphasis: "ghost",
						size: "sm",
						quiet: true,
						align: "end",
						// a pick goes somewhere, as a link does
						closeOnPick: true,
						entries: [
							{
								_tag: "Radio",
								group: "list",
								value: shows,
								options: LISTS.map(({ list, name }) => ({
									value: list,
									label: counts[list] === 0 ? name : `${name} (${counts[list]})`,
								})),
							},
						],
					},
					onEmit: only({
						RequestedPickRadio: ({ value }) => {
							const to = LISTS.find(({ list }) => list === value)
							return to && InboxNoticesMessage.PickedList({ list: to.list })
						},
					}),
				}),
				// the same empty state every section shows: what isn't here, what will be
				...(silent ? {} : { empty: emptyState(h, shows) }),
			},
		})
	},
})
