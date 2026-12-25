import { waitingIn } from "@kira/board/ApprovalGroups"
import type { Approval } from "@kira/board/Approvals"
import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import type { GroupListed } from "@kira/board/BotGroups"
import type { Connection } from "@kira/board/Connections"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	ApprovalsOf,
	actorsOf,
	Bots,
	BotNames,
	CONTACTS_A_READ,
	Contacts,
	GetMe,
	InboxOf,
	NotifySettingsOf,
	People,
	PlaySessionSound,
	prefixShown,
	RefreshInbox,
	RowCardsOf,
	ShowBrowserNotice,
} from "./Kira.ts"
import { ReadBotAsks } from "./bots/Asks.ts"
import { ConnectionsOf } from "./kira/Connections.ts"
import { HeldCall } from "@kira/wire/BotApi"
import { ROW_CARDS_A_READ } from "@kira/board/DataTables"
import type { RowCard } from "@kira/board/DataTables"
import { BOT_WAITS, botAskRows, waitingOn } from "./InboxBots.ts"
import { inboxItems } from "./InboxRows.ts"
import { countOnIcon } from "./DeviceSubscription.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"
import type { Actor } from "./Issue.ts"
import type { MeResult } from "./kira/Selectors.ts"

// One mark, two places: the rail button's corner (absolute) and the drawer link's side (inline).
// The number reads on the accent in both themes; past nine, "9+" — the round has room for no more.
const COUNTED = 9

const styles = stylex.create({
	count: {
		minWidth: 14,
		height: 14,
		paddingInline: 3,
		boxSizing: "border-box",
		display: "grid",
		placeItems: "center",
		borderRadius: 999,
		fontSize: 10,
		lineHeight: 1,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		color: color.accentFg,
		backgroundColor: color.accent,
		pointerEvents: "none",
	},
	onRail: {
		position: "absolute",
		insetBlockStart: 1,
		insetInlineEnd: 1,
	},
})

const waitingOf = (approvals: ReadonlyArray<Approval> | undefined, me: string | null) =>
	waitingIn(approvals ?? []).filter(({ approvals }) => approvals.some((each) => each.for === me))

/** The one array the inbox holds, as this tab reads it: what the rail counts and tells. */
const rowsOf = (read: {
	inbox: { readonly entries: ReadonlyArray<InboxEntry> } | undefined
	approvals: ReadonlyArray<Approval> | undefined
	chats: ReadonlyArray<ChatOfBot> | undefined
	groups: ReadonlyArray<GroupOfBot> | undefined
	bots: ReadonlyArray<BotOf>
	wants: Readonly<Record<string, HeldCall | null>>
	connections: ReadonlyArray<ToolOf>
	me: string | null
	actors: ReadonlyArray<Actor>
	prefix: string
	rows: ReadonlyArray<RowCard>
}): ReadonlyArray<InboxItem> =>
	inboxItems({
		notices: read.inbox?.entries ?? [],
		waiting: waitingOf(read.approvals, read.me),
		asks: botAskRows(
			waitingOn(read.bots, read.chats ?? [], read.groups ?? []),
			read.wants,
			read.connections,
		),
		me: read.me,
		actors: read.actors,
		prefix: read.prefix,
		rows: read.rows,
		channels: [],
	})

type InboxEntry = Parameters<typeof inboxItems>[0]["notices"][number]
type ChatOfBot = BotChat
type GroupOfBot = GroupListed
type BotOf = Pick<HostedBot, "id" | "name">
type ToolOf = Pick<Connection, "id" | "server" | "label">
type NamedBot =
	Parameters<typeof actorsOf>[1] extends AsyncResult.AsyncResult<infer A, unknown> ? A : never
type WhoResult = Parameters<typeof actorsOf>[0]

/** How many rows the inbox holds, beside an inbox link: nothing at 0. */
export const InboxCount = Html.component({
	name: "InboxCount",
	props: Schema.Struct({
		which: Schema.Literals(["all"]),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
		connections: { query: ConnectionsOf, args: () => ({}) },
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
		...BOT_WAITS,
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const rows = rowsOf(
			readOf(
				h.queries,
				{},
				Option.getOrElse(AsyncResult.value(h.queries.rows), () => []),
			),
		)
		return rows.length === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({ "aria-label": `${rows.length} waiting on you`, ...sx(styles.count) })
					.children(rows.length > COUNTED ? `${COUNTED}+` : String(rows.length))
	},
})

export const InboxDotMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	/** the rows of the inbox, each time any of them is new */
	Seen: { ids: Schema.Array(Schema.String) },
	/** conversations of bots that wait on their person, to read what each asks first */
	Asking: { chats: Schema.Array(Schema.String) },
	/** what a conversation that waits asks first: nothing where the host holds no call now */
	Wanted: { chat: Schema.String, ask: Schema.NullOr(HeldCall) },
	/** the browser's notice was pressed: what it is about opens */
	PressedNotice: { href: Schema.String },
})

/**
 * The rail's Inbox as a number badge: how many rows the inbox holds, and nothing at 0. Every kind
 * that newly enters the list — a notice, a command that waits on this person's yes, a conversation
 * of their bot — may say so in a browser notice and with a sound, while the tab is elsewhere and
 * they asked for it. The inbox is read again when the tab comes back.
 */
export const InboxDot = Html.component({
	name: "InboxDot",
	model: Schema.Struct({
		visible: Schema.Boolean,
		/** the rows heard this session; null until the inbox first loads */
		heard: Schema.NullOr(Schema.Array(Schema.String)),
		/** what each waiting conversation asks first, as it was last read */
		wants: Schema.Record(Schema.String, Schema.NullOr(HeldCall)).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
	}),
	message: InboxDotMessage,
	queries: {
		inbox: { query: InboxOf, args: () => ({}) },
		notify: { query: NotifySettingsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
		me: { query: GetMe, args: () => ({}) },
		approvals: { query: ApprovalsOf, args: () => ({}) },
		connections: { query: ConnectionsOf, args: () => ({}) },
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
		...BOT_WAITS,
	},
}).make({
	init: () => ({ visible: true, heard: null, wants: {} }),
	update: ($, message) => {
		const rows = rowsOf(
			readOf(
				$.queries,
				$.model.wants,
				Option.getOrElse(AsyncResult.value($.queries.rows), () => []),
			),
		)
		return InboxDotMessage.match(message, {
			Shown: ({ visible }) =>
				visible ? $.evolve({ visible }).run(RefreshInbox.make({})) : $.evolve({ visible }),
			// each conversation that waits is asked what it waits on, once as it comes to wait
			Asking: ({ chats }) => {
				const [first, ...rest] = chats.map((chat) =>
					ReadBotAsks.make({ id: chat }).pipe(
						Command.match({
							onSuccess: ({ asks }) => InboxDotMessage.Wanted({ chat, ask: asks[0] ?? null }),
							// one that could not be read is a row that says only that it needs them
							onFailure: () => Component.noop,
						}),
					),
				)
				return first === undefined ? $.model : $.run(first, ...rest)
			},
			Wanted: ({ chat, ask }) => $.evolve({ wants: { ...$.model.wants, [chat]: ask } }),
			Seen: ({ ids }) => {
				const { heard, visible } = $.model
				const first = heard === null
				const fresh = ids.filter((id) => !heard?.includes(id))
				const settings = Option.getOrUndefined(AsyncResult.value($.queries.notify))
				const browser = settings?.browser === true
				const sound = settings?.sound === true
				// what was already here when the tab opened, or what comes while it's in front, the badge says enough
				if (first || fresh.length === 0 || visible || (!browser && !sound)) {
					return $.evolve({ heard: ids })
				}
				const row = rows.find((each) => fresh.includes(each.id))
				if (row === undefined) {
					return $.evolve({ heard: ids })
				}
				return $.evolve({ heard: ids }).run(
					...(browser
						? [
								ShowBrowserNotice.make({
									// what the row is about, by its own name
									title: row.title,
									// who did what, never the words themselves: those stay in kira
									body: row.summary,
									tag: `kira-inbox-${row.id}`,
								}).pipe(
									Command.map((pressed) =>
										pressed ? InboxDotMessage.PressedNotice({ href: row.href }) : Component.noop,
									),
								),
							]
						: []),
					// the same short sound a session plays: one sound for anything newly waiting
					...(sound ? [PlaySessionSound.make({}).pipe(Command.asNoop)] : []),
				)
			},
			PressedNotice: ({ href }) => $.run(FollowLink.make({ href }).pipe(Command.asNoop)),
		})
	},
	subscriptions: ($) => {
		const chats = Option.getOrUndefined(AsyncResult.value($.queries.chats))
		const groups = Option.getOrUndefined(AsyncResult.value($.queries.groups))?.groups ?? []
		const bots = [$.queries.hosted, $.queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		)
		const rows = rowsOf(
			readOf(
				$.queries,
				$.model.wants,
				Option.getOrElse(AsyncResult.value($.queries.rows), () => []),
			),
		)
		return [
			HtmlSubscription.onVisibility((visible: boolean) => InboxDotMessage.Shown({ visible })),
			// the same count on kira's icon, where kira is on a Home Screen or a dock
			settled($) &&
				Subscription.make("icon-count", rows.length, (count: number) =>
					Stream.fromEffect(countOnIcon(count)).pipe(Stream.drain),
				),
			// once every source the rows come from is here — even with nothing in it: that the
			// tab opened with none is what makes the first that comes a new one, not one that
			// was there. A source that lands later would name rows that predate the tab.
			settled($) &&
				Subscription.make("inbox-rows", rows.map((row) => row.id).join(" "), (ids: string) =>
					Stream.make(InboxDotMessage.Seen({ ids: ids === "" ? [] : ids.split(" ") })),
				),
			// each conversation that waits is asked what it waits on, so its row says who wants what
			chats !== undefined &&
				Subscription.make(
					"dot-bot-asks",
					waitingOn(bots, chats, groups).map(({ chat, at }) => `${chat}:${at}`),
					(waiting: ReadonlyArray<string>) =>
						Stream.make(
							InboxDotMessage.Asking({ chats: waiting.map((each) => each.split(":")[0] ?? each) }),
						),
				),
		]
	},
	view: (h, model) => {
		const rows = rowsOf(
			readOf(
				h.queries,
				model.wants,
				Option.getOrElse(AsyncResult.value(h.queries.rows), () => []),
			),
		)
		return rows.length === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({
						"aria-label": `${rows.length} waiting on you`,
						...sx(styles.count, styles.onRail),
					})
					.children(rows.length > COUNTED ? `${COUNTED}+` : String(rows.length))
	},
})

/**
 * Whether every source the rows come from has said what it holds. The chats say only for
 * someone with a bot to wait on them (BOT_WAITS reads them then); with none, nothing waits.
 */
const settled = ($: {
	queries: {
		inbox: AsyncResult.AsyncResult<unknown, unknown>
		approvals: AsyncResult.AsyncResult<unknown, unknown>
		hosted: AsyncResult.AsyncResult<ReadonlyArray<unknown>, unknown>
		hostedShared: AsyncResult.AsyncResult<ReadonlyArray<unknown>, unknown>
		chats: AsyncResult.AsyncResult<unknown, unknown>
	}
}) => {
	const inbox = Option.getOrUndefined(AsyncResult.value($.queries.inbox)) !== undefined
	const approvals = Option.getOrUndefined(AsyncResult.value($.queries.approvals)) !== undefined
	const hosted = [
		Option.getOrUndefined(AsyncResult.value($.queries.hosted)),
		Option.getOrUndefined(AsyncResult.value($.queries.hostedShared)),
	]
	const bots =
		hosted[0] === undefined || hosted[1] === undefined
			? undefined
			: (hosted[0]?.length ?? 0) + (hosted[1]?.length ?? 0)
	const chats =
		bots === undefined || bots > 0
			? Option.getOrUndefined(AsyncResult.value($.queries.chats)) !== undefined
			: true
	return inbox && approvals && chats
}

/** What the row builder reads off this tab's queries. */
const readOf = (
	queries: {
		inbox: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<InboxEntry> }, unknown>
		approvals: AsyncResult.AsyncResult<ReadonlyArray<Approval>, unknown>
		chats: AsyncResult.AsyncResult<ReadonlyArray<ChatOfBot>, unknown>
		groups: AsyncResult.AsyncResult<{ readonly groups?: ReadonlyArray<GroupOfBot> }, unknown>
		hosted: AsyncResult.AsyncResult<ReadonlyArray<BotOf>, unknown>
		hostedShared: AsyncResult.AsyncResult<ReadonlyArray<BotOf>, unknown>
		me: MeResult
		people: WhoResult
		bots: AsyncResult.AsyncResult<NamedBot, unknown>
		named: AsyncResult.AsyncResult<NamedBot, unknown>
		contacts: AsyncResult.AsyncResult<
			ReadonlyArray<{ readonly id: string; readonly name: string }>,
			unknown
		>
		connections: AsyncResult.AsyncResult<ReadonlyArray<ToolOf>, unknown>
	},
	wants: Readonly<Record<string, HeldCall | null>>,
	rows: ReadonlyArray<RowCard>,
) => {
	const inbox = Option.getOrUndefined(AsyncResult.value(queries.inbox))
	const me = Option.getOrUndefined(AsyncResult.value(queries.me))?.email ?? null
	const chats = Option.getOrUndefined(AsyncResult.value(queries.chats))
	return {
		inbox,
		approvals: Option.getOrUndefined(AsyncResult.value(queries.approvals)),
		chats,
		groups: Option.getOrUndefined(AsyncResult.value(queries.groups))?.groups,
		bots: [queries.hosted, queries.hostedShared].flatMap((read) =>
			Option.getOrElse(AsyncResult.value(read), () => []),
		),
		wants,
		connections: Option.getOrElse(AsyncResult.value(queries.connections), () => []),
		me,
		actors: actorsOf(queries.people, queries.bots, queries.named, queries.contacts),
		prefix: prefixShown(queries.me),
		rows,
	}
}
