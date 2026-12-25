import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { chatLifeOf } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import {
	BotChatsMine,
	BotsMuted,
	HostedBots,
	HostedBotsShared,
	NotifySettingsOf,
	SeeBotChat,
	ShowBrowserNotice,
} from "../Kira.ts"
import { botChatHref } from "../routes.ts"
import { railDot } from "../ChatDot.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { GroupOf, GroupsOf, SeeGroupChat } from "./GroupCalls.ts"
import { FollowLink } from "../ui/uicontext/components/app/FollowLink.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { botsListed, groupUnread } from "./Sidebar.ts"
import { stillOpen } from "../StillOpen.ts"

// How many bots wait on their person, on the main navigation's Bots: the ones the Bots sidebar
// lists under Needs you, counted from the same reading of them. With none waiting, a dot while one
// said something they have not opened: what a bot does on its own is told nowhere else.
// Mounted on every page, it also says so in a browser notice when a chat comes to wait while the
// tab is behind another, and reads what the open chat says as it shows.

const styles = stylex.create({
	count: {
		position: "absolute",
		insetBlockStart: 1,
		insetInlineEnd: 1,
		minWidth: 14,
		height: 14,
		paddingInline: 3,
		boxSizing: "border-box",
		display: "grid",
		placeItems: "center",
		borderRadius: 999,
		// the number is drawn as large as its small round allows
		fontSize: 10,
		lineHeight: 1,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		color: color.panel,
		backgroundColor: color.warning,
		pointerEvents: "none",
	},
})

/** Past this many, "9+": the mark has room for little more. */
const COUNTED = 9

/**
 * The chats that wait on their person for an answer only the chat takes, among these bots', with the
 * bot of each. One that waits for a yes to a held command is left out: that has its own row in the
 * inbox, and its own notice.
 */
export const waitingChats = (
	bots: ReadonlyArray<Pick<HostedBot, "id" | "name">>,
	chats: ReadonlyArray<BotChat>,
): ReadonlyArray<{ readonly chat: string; readonly name: string }> =>
	chats.flatMap((chat) => {
		const bot = bots.find((each) => each.id === chat.bot)
		return bot !== undefined && chatLifeOf(chat)._tag === "Waiting" && chat.needs !== "yes"
			? [{ chat: chat.id, name: bot.name }]
			: []
	})

export const BotsNeedYouMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	/** the chats that wait on the reader now, each time they are others */
	Waits: { chats: Schema.Array(Schema.String) },
	/** the browser's notice of a waiting chat was pressed: the chat opens */
	PressedNotice: { chat: Schema.String },
	/** the open chat has an answer its reader has not read, and it is showing */
	Reading: { chat: Schema.String, at: Schema.Int },
	/** a member of the open conversation of several bots has an answer its reader has not read, and it is showing */
	ReadingLane: { chat: Schema.String, at: Schema.Int },
})

const botsOf = (queries: {
	readonly bots: AsyncResult.AsyncResult<ReadonlyArray<HostedBot>, unknown>
	readonly shared: AsyncResult.AsyncResult<ReadonlyArray<HostedBot>, unknown>
}) => [queries.bots, queries.shared].flatMap((read) => Option.getOrElse(stillOpen(read), () => []))

export const BotsNeedYou = Html.component({
	name: "BotsNeedYou",
	props: Schema.Struct({
		/** the chat with a bot that is open, if one is: what it says is read as it shows */
		open: Schema.NullOr(Schema.String),
		/** the conversation of several bots that is open, if one is: what its members say is read as it shows */
		group: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		visible: Schema.Boolean,
		/** the chats this tab knows to wait; null until they first load, and those are no news */
		known: Schema.NullOr(Schema.Array(Schema.String)),
	}),
	message: BotsNeedYouMessage,
	// one who may only look marks nothing read
	reads: { looking: lookingSource },
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		// read on every page, so only for someone who has a bot to wait on them
		chats: {
			query: BotChatsMine,
			args: ({ queries }) =>
				[queries.bots, queries.shared].some(
					(read) => Option.getOrElse(stillOpen(read), () => []).length > 0,
				)
					? {}
					: undefined,
		},
		muted: { query: BotsMuted, args: () => ({}) },
		groups: { query: GroupsOf, args: () => ({}) },
		notify: { query: NotifySettingsOf, args: () => ({}) },
		// the open conversation's members, only while one is open
		group: {
			query: GroupOf,
			args: ({ props }) => (props.group === null ? undefined : { id: props.group }),
		},
	},
}).make({
	init: () => ({ visible: true, known: null }),
	update: ($, message) =>
		BotsNeedYouMessage.match(message, {
			Shown: ({ visible }) => $.evolve({ visible }),
			Waits: ({ chats }) => {
				const known = $.model.known
				const next = $.evolve({ known: chats })
				const browser = Option.getOrUndefined(stillOpen($.queries.notify))?.browser === true
				// in front, the count and the page say it
				if (known === null || $.model.visible || !browser) {
					return next
				}
				const waiting = waitingChats(
					botsOf($.queries),
					Option.getOrElse(stillOpen($.queries.chats), () => []),
				)
				const fresh = waiting.filter(({ chat }) => chats.includes(chat) && !known.includes(chat))
				return next.run(
					...fresh.map(({ chat, name }) =>
						ShowBrowserNotice.make({
							title: `${name} needs you`,
							// never what it asks: that stays in kira
							body: "It waits for your answer in its chat.",
							tag: `kira-bot-${chat}`,
						}).pipe(
							Command.map((pressed) =>
								pressed ? BotsNeedYouMessage.PressedNotice({ chat }) : Component.noop,
							),
						),
					),
				)
			},
			PressedNotice: ({ chat }) =>
				$.run(FollowLink.make({ href: botChatHref(chat) }).pipe(Command.asNoop)),
			Reading: ({ chat, at }) =>
				lookingOf($)
					? $.model
					: $.set($.model).run(
							SeeBotChat.make({ id: chat, at }).pipe(
								Command.match({
									// one that could not be read stays unread: the sidebar still says it
									onSuccess: () => Component.noop,
									onFailure: () => Component.noop,
								}),
							),
						),
			ReadingLane: ({ chat, at }) =>
				lookingOf($)
					? $.model
					: $.set($.model).run(
							SeeGroupChat.make({ id: chat, at }).pipe(
								Command.match({
									// one that could not be read stays unread: the sidebar still says it
									onSuccess: () => Component.noop,
									onFailure: () => Component.noop,
								}),
							),
						),
		}),
	subscriptions: ($) => {
		const chats = Option.getOrUndefined(stillOpen($.queries.chats))
		const open = chats?.find((chat) => chat.id === $.props.open)
		// the members of the open conversation that said something, each with when
		const lanes = Option.getOrUndefined(stillOpen($.queries.group))?.members.flatMap((member) =>
			member.chat !== null && member.unreadAt !== null
				? [{ chat: member.chat, at: member.unreadAt }]
				: [],
		)
		return [
			HtmlSubscription.onVisibility((visible: boolean) => BotsNeedYouMessage.Shown({ visible })),
			chats !== undefined &&
				Subscription.make(
					"bots-waiting",
					waitingChats(botsOf($.queries), chats).map(({ chat }) => chat),
					(ids: ReadonlyArray<string>) => Stream.make(BotsNeedYouMessage.Waits({ chats: ids })),
				),
			// each answer once, as it comes or as the tab comes back to it
			$.model.visible &&
				open !== undefined &&
				typeof open.unreadAt === "number" &&
				Subscription.make(
					"bot-chat-open",
					[open.id, open.unreadAt],
					(deps: ReadonlyArray<string | number>) =>
						Stream.make(BotsNeedYouMessage.Reading({ chat: String(deps[0]), at: Number(deps[1]) })),
				),
			$.model.visible &&
				lanes !== undefined &&
				lanes.length > 0 &&
				Subscription.make(
					"group-lanes-open",
					lanes.flatMap(({ chat, at }) => [chat, at]),
					(deps: ReadonlyArray<string | number>) =>
						Stream.fromIterable(
							Array.from({ length: deps.length / 2 }, (_, index) =>
								BotsNeedYouMessage.ReadingLane({
									chat: String(deps[index * 2]),
									at: Number(deps[index * 2 + 1]),
								}),
							),
						),
				),
		]
	},
	view: (h) => {
		const chats = Option.getOrElse(stillOpen(h.queries.chats), () => [])
		const muted = Option.getOrElse(stillOpen(h.queries.muted), () => [])
		const listed = botsListed(botsOf(h.queries), chats, null, muted)
		const waiting = listed.filter(({ doing }) => doing._tag === "NeedsYou").length
		const unread =
			listed.some((bot) => bot.unread) ||
			(Option.getOrUndefined(stillOpen(h.queries.groups))?.groups ?? []).some((group) =>
				groupUnread(group, muted),
			)
		return waiting === 0
			? unread
				? railDot(h, "bots")
				: h.span.attrs({ hidden: "" })
			: h.span
					.attrs({ "aria-hidden": "true", "data-bots-waiting": "", ...sx(styles.count) })
					.children(waiting > COUNTED ? `${COUNTED}+` : String(waiting))
	},
})
