import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import type { InboxNotice } from "@kira/board/Notices"
import { ROW_CARDS_A_READ } from "@kira/board/DataTables"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { groupOf, waitingIn } from "@kira/board/ApprovalGroups"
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
import { ConnectionsOf } from "./kira/Connections.ts"
import { channelTitle } from "./Chat.ts"
import { inboxHref } from "./routes.ts"
import { Inbox } from "./ui/uicontext/components/Inbox.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"

import { approvalRow, inboxItems } from "./InboxRows.ts"
import type { InboxProps } from "./ui/uicontext/components/Inbox.core.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

/** What the side column says, beside the page, when the list holds nothing: one quiet line. */
const BESIDE_EMPTY = "Nothing waiting on you"

/** What the inbox says where a list would be, or beside one that lists nothing. */
export const emptyState = <M>(h: Html.H<M>) =>
	EmptyState(h, {
		title: "Nothing is waiting on you",
		hint: "Questions for you, work given to you, and anything of yours that stopped show here. Chat has its own counts.",
		art: "tray",
		density: "comfortable",
		placement: "page",
	})

const OpenNotice = Schema.Struct({ item: Schema.String, cause: Schema.optional(Schema.Int) })

/** What opens once the open notice is done with: a notice, read as it opens, or a held command. */
const Next = Schema.Union([
	Schema.TaggedStruct("Notice", { ...OpenNotice.fields, href: Schema.String }),
	Schema.TaggedStruct("Approval", { href: Schema.String }),
])

/** What Undo needs to restore a dismissed notice. */
const DoneNotice = Schema.TaggedStruct("Done", {
	item: Schema.String,
	was: Schema.Literals(["read", "unread"]),
	title: Schema.String,
	/** where it was open beside the list, for Undo to open it again; null when it was not */
	href: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
const Dismissal = { last: DoneNotice, next: Schema.NullOr(Next) }

const InboxNoticesMessage = UiSchema.TaggedEnum({
	Opened: OpenNotice.fields,
	/**
	 * walked to by j or k while a notice is open beside the list: it opens in that one's place at
	 * `href`, and is read as a click on it reads it
	 */
	Walked: { ...OpenNotice.fields, href: Schema.String },
	/** walked to by j or k, a held command: it opens, and stays until it is answered */
	WalkedToApproval: { href: Schema.String },
	Done: Dismissal,
	Dismissed: { ...Dismissal, request: Schema.Int },
	/** e, or Done, on a row that only its answer takes away: the list says so, in a toast */
	Explain: { item: Schema.String },
	/** the bar's Undo (or Z), for the notice the bar names */
	Undone: { offer: DoneNotice },
	UndoFailed: { last: DoneNotice, confirmed: Schema.Int, reason: Schema.String },
	/** conversations of bots that wait on their person, each as it stood when it was last read */
	Asking: { chats: Schema.Array(Schema.String) },
	/** what a conversation that waits asks first: nothing where the host holds no call now */
	Wanted: { chat: Schema.String, ask: Schema.NullOr(HeldCall) },
	Marked: { reason: Schema.NullOr(Schema.String) },
})

/**
 * What this app's inbox turns on, in one place: its page gives the list exactly this, and the keys
 * sheet reads the same value, so a tool turned on here shows its key in the sheet without anyone
 * remembering to add it.
 */
export const INBOX_SETUP: Pick<InboxProps, "label" | "placement"> & { readonly undoes?: boolean } =
	{
		label: "Inbox",
		placement: "side",
		undoes: true,
	}

/** The notice of a Done, one at a time: a new Done replaces it, and its time starts again. */
const DONE_TOAST = "inbox:done"
/** What a press of Undo on that notice sends, with the notice it brings back. */
const UNDO_DONE = "inbox:undo-done"
/** How long it stays, as long as the pointer or focus is not on it. */
const DONE_TOAST_TIME = 6000
/** The toast that says why a question has no Done. */
const EXPLAIN_TOAST = "inbox:explain"

/** What a notice marked done says, with Undo: the list never holds space for it. */
const doneToast = ({ item, title, was }: typeof DoneNotice.Type) =>
	({
		id: DONE_TOAST,
		title: `Done: ${title}`,
		timeout: DONE_TOAST_TIME,
		action: { label: "Undo", event: UNDO_DONE, detail: [item, was, title] },
	}) as const

// The toast outlives the list. Only the list that dismissed the notice may reopen its page.
const onUndo = <M>(pressed: (last: typeof DoneNotice.Type) => M) =>
	onToastAction(UNDO_DONE, ([item, was, title]) =>
		item !== undefined && (was === "read" || was === "unread") && title !== undefined
			? pressed({ _tag: "Done", item, was, title, href: null })
			: undefined,
	)

const restore = <M>(last: typeof DoneNotice.Type, failed: (reason: string) => M) =>
	MarkNotice.make({ id: Number(last.item), state: last.was }).pipe(
		settledAs((reason) => (reason === null ? Component.noop : failed(reason))),
	)

const retryUndo = (last: typeof DoneNotice.Type, reason: string) =>
	showToast({
		...doneToast(last),
		title: `Couldn't restore ${last.title}`,
		description: reason,
		variant: "danger",
	})

const UndoInboxDoneMessage = UiSchema.TaggedEnum({
	Pressed: { last: DoneNotice },
	Failed: { last: DoneNotice, reason: Schema.String },
})

/** Hears the toast only while the Inbox is away. */
export const UndoInboxDone = Html.component({
	name: "UndoInboxDone",
	model: Schema.Struct({}),
	message: UndoInboxDoneMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [onUndo((last) => UndoInboxDoneMessage.Pressed({ last }))],
	update: ($, message) =>
		UndoInboxDoneMessage.match(message, {
			Pressed: ({ last }) =>
				$.run(restore(last, (reason) => UndoInboxDoneMessage.Failed({ last, reason }))),
			Failed: ({ last, reason }) => $.send(ToastProvider, retryUndo(last, reason)),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})

/** What pressing Done on a question says: it is answered where it is asked. */
const explainToast = () =>
	({
		id: EXPLAIN_TOAST,
		title: "Answer it to clear it.",
		timeout: DONE_TOAST_TIME,
	}) as const

const follow = (href: string) => FollowLink.make({ href }).pipe(Command.asNoop)

/**
 * The signed-in person's inbox as one list: what needs them, oldest first — approvals that wait on
 * their yes, conversations of their bots that wait, and notices (InboxRows.ts puts the one array
 * together). On a wide frame it is the sidebar, beside the page that shows the open notice
 * (InboxPage.ts); on a phone it is the page. Opening a row shows its record and marks it read;
 * done takes it out until something new happens there, and a question is answered where it is
 * asked, so it has no Done.
 */
export const InboxNotices = Html.component({
	name: "InboxNotices",
	// the shell's clock: this screen says how long ago things were
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		open: Schema.NullOr(Schema.String),
		/**
		 * "beside": in the sidebar, where the page beside it says what an inbox with nothing in it has
		 * to say. "alone", the default: the whole page, which says it here.
		 */
		stands: Schema.optional(Schema.Literals(["beside", "alone"])),
	}),
	model: Schema.Struct({
		last: Schema.Union([Schema.TaggedStruct("None", {}), DoneNotice]),
		/** Dismissals can finish out of order. Only the newest successful one owns Undo. */
		requested: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		confirmed: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** what each waiting conversation asks first, as it was last read; a row says it while it waits */
		wants: Schema.Record(Schema.String, Schema.NullOr(HeldCall)).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
	}),
	message: InboxNoticesMessage,
	queries: {
		preferences: ownKeysQuery,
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
						Option.getOrUndefined(stillOpen(queries.inbox))
							?.entries.filter((entry) => entry.subjectType === "row")
							.map((entry) => entry.subject),
					),
				].toSorted()
				return ids.length === 0 ? undefined : { ids: ids.slice(0, ROW_CARDS_A_READ) }
			},
		},
	},
}).make({
	init: () => ({ last: { _tag: "None" as const }, requested: 0, confirmed: 0, wants: {} }),
	subscriptions: ($) => {
		const chats = Option.getOrUndefined(stillOpen($.queries.chats))
		const groups = Option.getOrUndefined(stillOpen($.queries.groups))?.groups ?? []
		const bots = [$.queries.hosted, $.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(stillOpen(read), () => []),
		)
		return [
			// Undo on the notice of a Done does what z does: take back the last one
			onUndo((offer) => InboxNoticesMessage.Undone({ offer })),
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
		const read = ({ item, cause }: typeof OpenNotice.Type) =>
			MarkNotice.make({ id: Number(item), state: "read", seen: cause }).pipe(marked)
		return InboxNoticesMessage.match(message, {
			// the row is a link: the page it names opens on its own
			Opened: (row) => $.run(read(row)),
			Walked: (row) => $.run(follow(row.href), read(row)),
			WalkedToApproval: ({ href }) => $.run(follow(href)),
			Done: ({ last, next }) => {
				const request = $.model.requested + 1
				return $.evolve({ requested: request }).run(
					MarkNotice.make({ id: Number(last.item), state: "done" }).pipe(
						settledAs((reason) =>
							reason === null
								? InboxNoticesMessage.Dismissed({ last, next, request })
								: InboxNoticesMessage.Marked({ reason }),
						),
					),
				)
			},
			Dismissed: ({ last, next, request }) => {
				if (request < $.model.confirmed) {
					return $.model
				}
				const done = $.evolve({ last, confirmed: request }).send(
					ToastProvider,
					showToast(doneToast(last)),
				)
				if (last.href === null || $.props.open !== last.item || request !== $.model.requested) {
					return done
				}
				const opened = done.run(follow(next?.href ?? inboxHref()))
				return next?._tag === "Notice" ? opened.run(read(next)) : opened
			},
			// only the notice the bar names; asked for another (a bar that has since changed), nothing
			Undone: ({ offer }) => {
				const { confirmed } = $.model
				const last = confirmed === 0 ? offer : $.model.last
				if (last._tag !== "Done" || last.item !== offer.item) {
					return $.model
				}
				// taken back by the notice's Undo or by z: the notice that offered it goes
				const back = $.evolve({ last: { _tag: "None" } })
					.send(ToastProvider, closeToast(DONE_TOAST))
					.run(
						restore(last, (reason) => InboxNoticesMessage.UndoFailed({ last, confirmed, reason })),
					)
				return last.href === null ? back : back.run(follow(last.href))
			},
			UndoFailed: ({ last, confirmed, reason }) => {
				if (confirmed !== $.model.confirmed) {
					return $.send(
						ToastProvider,
						failedToast("inbox", `Couldn't restore ${last.title}`, reason),
					)
				}
				return $.evolve({ last }).send(ToastProvider, retryUndo(last, reason))
			},
			Explain: () => $.send(ToastProvider, showToast(explainToast())),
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
		const inbox = Option.getOrUndefined(stillOpen(h.queries.inbox))
		const failed = AsyncResult.isFailure(h.queries.inbox) && inbox === undefined
		const prefix = prefixShown(h.queries.me)
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts)
		const channels = Option.getOrElse(stillOpen(h.queries.channels), () => [])
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email ?? null
		const held = Option.getOrUndefined(stillOpen(h.queries.approvals))
		const waiting = waitingIn(held ?? [])
		// the bots' conversations held on a call: a row each, saying what its bot wants first
		const bots = [h.queries.hosted, h.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(stillOpen(read), () => []),
		)
		const botChats = Option.getOrUndefined(stillOpen(h.queries.chats))
		const askRows = botAskRows(
			waitingOn(
				bots,
				botChats ?? [],
				Option.getOrUndefined(stillOpen(h.queries.groups))?.groups ?? [],
			),
			model.wants,
			Option.getOrElse(stillOpen(h.queries.connections), () => []),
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
		const rowCards = Option.getOrElse(stillOpen(h.queries.rows), () => [])
		// a direct conversation is named by who else is in it, as the row's toast says it
		const nameOf = (notice: InboxNotice): string => {
			if (notice.subjectType !== "channel") {
				return notice.title
			}
			return channelTitle({ id: notice.subject, title: notice.title }, channels, me, actors)
		}
		// the one array the list shows: held approvals for this person, bot asks, then notices
		const items = inboxItems({
			notices: inbox?.entries ?? [],
			waiting,
			asks: askRows,
			me,
			actors,
			prefix,
			rows: rowCards,
			channels,
		})
		const noticeOf = (item: string) => inbox?.entries.find((entry) => String(entry.id) === item)
		const opened = (item: string) => ({ item, cause: noticeOf(item)?.cause })
		const hrefOf = (item: string) => items.find((row) => row.id === item)?.href
		/** The first of these rows that opens beside the list: a held command, or a notice. */
		const nextOf = (rows: ReadonlyArray<string>): typeof Next.Type | null => {
			for (const item of rows) {
				const href = hrefOf(item)
				if (href !== undefined && item.startsWith("approval:")) {
					return { _tag: "Approval", href }
				}
				if (href?.startsWith(`/inbox/notice/${item}`) === true) {
					return { _tag: "Notice", ...opened(item), href }
				}
			}
			return null
		}
		// beside the page, the page has the longer empty words: the column says one short line
		const silent = h.props.stands === "beside"
		// the empty words wait for what the list holds to be read: until then something may yet come
		const reading =
			inbox === undefined ||
			AsyncResult.isInitial(h.queries.approvals) ||
			(bots.length > 0 && botChats === undefined)
		if (failed) {
			return NotLoaded(h, { key: "inbox-failed", props: { what: "your inbox" } })
		}
		return Inbox(h, {
			key: "inbox",
			props: {
				ownKeys: ownKeysOf(h),
				...INBOX_SETUP,
				// the page's list: j and k reach it from anywhere on the page
				pageKeys: true,
				items,
				current,
				...(silent ? { empty: BESIDE_EMPTY } : {}),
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
					item.startsWith("approval:") || isBotAskRow(item)
						? undefined
						: InboxNoticesMessage.Opened(opened(item)),
				// only a notice that opens beside the list, in the open one's place: one that
				// opens on a page of its own (an automation, a session) is not walked into
				RequestedFollow: ({ item }) => {
					const to = nextOf([item])
					return to === null
						? undefined
						: to._tag === "Approval"
							? InboxNoticesMessage.WalkedToApproval({ href: to.href })
							: InboxNoticesMessage.Walked({ item: to.item, cause: to.cause, href: to.href })
				},
				RequestedDone: ({ item, onward }) => {
					const href = h.props.open === item ? hrefOf(item) : undefined
					const notice = noticeOf(item)
					return InboxNoticesMessage.Done({
						last: {
							_tag: "Done",
							item,
							was: notice?.state === "unread" ? "unread" : "read",
							title: notice === undefined ? "a notice" : nameOf(notice),
							href: href ?? null,
						},
						next: href === undefined ? null : nextOf(onward),
					})
				},
				RequestedExplain: ({ item }) => InboxNoticesMessage.Explain({ item }),
				RequestedUndo: ({ id }) =>
					model.last._tag === "Done" && model.last.item === id
						? InboxNoticesMessage.Undone({ offer: model.last })
						: undefined,
			}),
			// the same empty state the page shows: what isn't here, what will be
			...(silent ? {} : { slots: { empty: emptyState(h) } }),
		})
	},
})

export { openRow } from "./InboxRows.ts"
