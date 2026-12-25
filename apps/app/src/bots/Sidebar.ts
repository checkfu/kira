import { lookingOf, lookingSource } from "../Looking.ts"
import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { chatLifeOf } from "@kira/board/HostedBots"
import { GROUP_MEMBERS_MOST, GROUP_TITLE_MOST } from "@kira/board/BotGroups"
import type { GroupListed } from "@kira/board/BotGroups"
import type { BotPlaces } from "@kira/board/BotPlaces"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { SHOWN } from "../CodeRows.ts"
import type { Standing } from "../CodeRows.ts"
import { mutedMark } from "../ChannelMark.ts"
import {
	PinBotReply,
	BotReplyPins,
	BotChatsMine,
	BotPlacesOf,
	BotsMuted,
	HostedBots,
	HostedBotsShared,
	People,
} from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { AppRoute, botChatHref, botGroupHref, hostedBotHref } from "../routes.ts"
import { keptDrawn } from "../Drawn.ts"
import { sidebar, sidebarHeading, sidebarLink } from "../Sidebar.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import type { WorkspaceStatus } from "../ui/uicontext/components/WorkspaceList.ts"
import { botDoing, CHATS_SPEAKING, doingWords } from "./Doing.ts"
import { RowMenu } from "./RowMenu.ts"
import type { RowPlace } from "./RowMenu.ts"
import { SectionHead } from "./SectionHead.ts"
import type { BotDoing } from "./Doing.ts"
import { BotFace } from "./Face.ts"
import { GroupsOf, MakeGroup } from "./GroupCalls.ts"
import { speakerOf, standingFace } from "./GroupRounds.ts"
import { stillOpen } from "../StillOpen.ts"

// The Bots sidebar: one list of the person's conversations — a bot's, or several bots' — newest
// first, each a row with its faces, its name, what was last said in it, and a dot while something
// in it waits to be read; a row's menu pins it, puts it in a section of the person's own, marks it
// unread or mutes it. What is pinned stands first, then the sections. Over the list, a way to begin one: a bot to talk
// to, or two or more of theirs together. At the foot, Your bots and the connections page.

/** The most chats shown under the open conversation: the rest are on the bot's own page. */
export const SESSIONS_SHOWN = CHATS_SPEAKING

/** Before the read of where things stand has answered: all of them in the one list. */
const NOWHERE: BotPlaces = { sections: [], places: [] }

/** Whether a read has answered, with its answer or a failure: the list is then what it is. */
const readOf = (result: AsyncResult.AsyncResult<unknown, unknown>): boolean =>
	AsyncResult.isSuccess(result) || AsyncResult.isFailure(result)

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, flexGrow: 1 },
	scroll: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minHeight: 0,
		flexGrow: 1,
		overflowY: "auto",
		marginBlockStart: space.sm,
	},
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	// a conversation: its row, and its menu's room beside it
	bot: { position: "relative", display: "flex", flexDirection: "column", gap: 2 },
	botRow: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: density.header,
		paddingBlock: 4,
		paddingInlineStart: 6,
		paddingInlineEnd: { default: 6, "@media (pointer: coarse)": 48 },
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	face: { flexShrink: 0, width: 28, height: 28 },
	// several bots' faces, stacked over one another a little
	faces: { display: "flex", height: 28, alignItems: "center" },
	over: { marginInlineStart: -10 },
	words: { display: "flex", flexDirection: "column", minWidth: 0, flexGrow: 1, gap: 1 },
	line: { display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 },
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
		fontWeight: 500,
	},
	preview: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.meta,
		color: color.muted,
	},
	needs: { color: color.warning },
	// what the list says while it is empty: it wraps, a row's preview does not
	none: { margin: 0, paddingInline: 8, paddingBlock: 6, fontSize: font.meta, color: color.muted },
	// the menu's room, beside the second line
	second: { marginInlineEnd: { default: 24, "@media (pointer: coarse)": 0 } },
	unread: { fontWeight: 650 },
	dot: {
		flexShrink: 0,
		alignSelf: "center",
		width: 7,
		height: 7,
		borderRadius: 999,
		backgroundColor: color.accent,
	},
	// shown on the row it is for, and while it is open; always where nothing hovers
	menu: {
		position: "absolute",
		// beside the second line, under the dot; a finger's is as tall as the row, and has its own room
		insetBlockStart: { default: 20, "@media (pointer: coarse)": 2 },
		insetInlineEnd: 3,
		opacity: {
			default: 1,
			"@media (hover: hover) and (pointer: fine)": {
				default: 0,
				[stylex.when.ancestor(":hover")]: 1,
				[stylex.when.ancestor(":has(:focus-visible)")]: 1,
				[stylex.when.ancestor(":has([aria-haspopup][aria-expanded=true])")]: 1,
			},
		},
	},
	group: { display: "flex", flexDirection: "column", gap: 2, marginBlockEnd: space.sm },
	// a chat of the bot's that is not the conversation, said under the row
	asking: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		marginInlineStart: 36,
		paddingInline: 6,
		paddingBlock: 4,
		borderRadius: 6,
		fontSize: font.meta,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	bad: { color: color.danger },
	age: {
		flexShrink: 0,
		fontSize: font.meta,
		color: color.faint,
		fontVariantNumeric: "tabular-nums",
	},
	foot: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingBlock: space.sm,
		borderTopWidth: 1,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	fields: { display: "flex", flexDirection: "column", gap: space.md },
	picks: { display: "flex", flexDirection: "column", gap: space.xs },
	pick: { display: "flex", alignItems: "center", minHeight: 32 },
	newConversation: { alignSelf: "start" },
})

/** A standing's mark and words, as Code's list has them. */
const said = (standing: Standing) => ({
	status: SHOWN[standing].status,
	words: SHOWN[standing].word,
})

/**
 * How a conversation stands, as the list's marks say it: the marks and words Code's list uses
 * (CodeRows.ts), so a conversation reads one way wherever it is listed. Null when it rests and
 * nothing needs saying.
 */
export const sessionStanding = (
	chat: Pick<BotChat, "run" | "failure" | "standing" | "needs">,
): { readonly status: WorkspaceStatus; readonly words: string } | null => {
	switch (chatLifeOf(chat)._tag) {
		case "Starting": {
			return said("starting")
		}
		case "NotStarted": {
			return said("not_started")
		}
		case "Working": {
			return said("working")
		}
		case "Waiting": {
			return said("needs_you")
		}
		case "Resting": {
			return null
		}
	}
}

/** A bot as its row shows it: what it is doing or last did, in a few words, and when. */
export interface BotListed {
	readonly bot: HostedBot
	/** its sessions with the reader, newest first */
	readonly sessions: ReadonlyArray<BotChat>
	readonly preview: string
	readonly tone: "plain" | "needs" | "bad"
	/** what it is doing, as its face shows it */
	readonly doing: BotDoing
	/** when it last moved, as epoch milliseconds; null with no session yet */
	readonly at: number | null
	/** its reader muted it: what it says is not shown as unread */
	readonly muted: boolean
	/** it said something its reader has not opened */
	readonly unread: boolean
}

const TONES: Readonly<Record<BotDoing["_tag"], BotListed["tone"]>> = {
	Resting: "plain",
	Working: "plain",
	NeedsYou: "needs",
	Paused: "plain",
	Failed: "bad",
}

/** A chat's title in one line of its own, with the connected app that started it, if one did. */
const titleShown = (chat: BotChat | undefined): string =>
	chat === undefined ? "" : chat.askedBy ? `${chat.askedBy} asked: ${chat.title}` : chat.title

/**
 * Your bots as the list reads them, in the order given. A bot says first what needs its person
 * (it could not be made, a session waits on them), then what it is doing and for how long, then
 * what it last did.
 */
export const botsListed = (
	bots: ReadonlyArray<HostedBot>,
	chats: ReadonlyArray<BotChat>,
	now: number | null = null,
	muted: ReadonlyArray<string> = [],
): ReadonlyArray<BotListed> =>
	bots.map((bot) => {
		const sessions = chats.filter((chat) => chat.bot === bot.id)
		const doing = botDoing(bot, sessions)
		return {
			bot,
			sessions,
			preview: doingWords(doing, now) ?? (titleShown(sessions[0]) || "No chats yet"),
			tone: TONES[doing._tag],
			doing,
			at: sessions[0]?.updatedAt ?? null,
			muted: muted.includes(bot.id),
			unread: !muted.includes(bot.id) && sessions.some(isUnread),
		}
	})

/** A conversation that said something its reader has not opened: never one that is at work again. */
const isUnread = (chat: BotChat) =>
	typeof chat.unreadAt === "number" && chatLifeOf(chat)._tag === "Resting"

/** A session that waits on its person, other than the conversation the row opens. */
const askingElsewhere = ({ sessions, doing }: BotListed): BotChat | undefined =>
	doing._tag === "NeedsYou" &&
	!sessions.some((chat) => chat.main === true && chatLifeOf(chat)._tag === "Waiting")
		? sessions.find((chat) => chatLifeOf(chat)._tag === "Waiting")
		: undefined

/**
 * The session to show under a conversation's row, when what the row tells of is not in the
 * conversation itself: the one that waits on its person, or else the newest they have not read.
 */
export const elsewhere = (listed: BotListed): BotChat | undefined =>
	askingElsewhere(listed) ??
	(listed.unread && !listed.sessions.some((chat) => chat.main === true && isUnread(chat))
		? listed.sessions.find(isUnread)
		: undefined)

export const SidebarMessage = UiSchema.TaggedEnum({
	Unpin: { chat: Schema.String, turn: Schema.String },
	/** the picker opened or shut; shut, it keeps nothing */
	ChangedOpen: { open: Schema.Boolean },
	ToggledBot: { bot: Schema.String, on: Schema.Boolean },
	TypedTitle: { value: Schema.String },
	PickedLead: { value: Schema.String },
	ClickedBegin: {},
	/** the conversation of several bots was made: it opens */
	SucceededMakeGroup: { id: Schema.String },
	FailedMakeGroup: { error: Schema.String },
})

/** A new conversation not yet begun: what the picker starts from, and what Cancel goes back to. */
const BLANK = { title: "", chosen: [], lead: null, asked: IDLE }

/** Whether a bot can be put in a conversation: one that could not be made answers nobody. */
const canJoin = (bot: HostedBot) => bot.state !== "failed"

/** Why a teammate's bot is offered for a conversation of its own and not beside others. */
const SHARED_ALONE = "A teammate's bot can only be talked to on its own."

/**
 * A group said something its reader has not opened: one of its members answered and is not at work
 * again, and the member's bot is not one they muted.
 */
export const groupUnread = (group: GroupListed, muted: ReadonlyArray<string>): boolean =>
	group.members.some(
		(member) =>
			member.unreadAt !== null &&
			member.standing !== "working" &&
			member.standing !== "waiting" &&
			!muted.includes(member.bot),
	)

/** What a group's row says after its name: who is answering, or what its person last said, or its bots. */
const noteOf = (group: GroupListed) => {
	const waiting = group.members.find((member) => member.standing === "waiting")
	if (waiting !== undefined) {
		return `${waiting.name} needs you`
	}
	const speaking = speakerOf(group)
	return speaking !== undefined
		? `${speaking.name} is answering`
		: group.said !== null
			? `You: ${group.said.replaceAll(/\s+/gu, " ").trim()}`
			: group.members.map((member) => member.name).join(", ")
}

export const BotsSidebar = Html.component({
	name: "BotsSidebar",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** the bot whose own page is open, if one is */
		bot: Schema.NullOr(Schema.String),
		/** the open conversation, if one is */
		chat: Schema.NullOr(Schema.String),
		/** the open group conversation, if one is */
		group: Schema.NullOr(Schema.String),
		/** which of the section's other pages is open, if one is */
		page: Schema.NullOr(Schema.Literals(["new", "activity", "files", "connections"])),
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		title: Schema.String,
		chosen: Schema.Array(Schema.String),
		/** the bot a message that names none goes to; null: the first chosen */
		lead: Schema.NullOr(Schema.String),
		asked: Asked,
	}),
	message: SidebarMessage,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		chats: { query: BotChatsMine, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		pins: { query: BotReplyPins, args: () => ({}) },
		muted: { query: BotsMuted, args: () => ({}) },
		places: { query: BotPlacesOf, args: () => ({}) },
		groups: { query: GroupsOf, args: () => ({}) },
	},
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ open: false, title: "", chosen: [], lead: null, asked: IDLE }),
	update: ($, message) =>
		SidebarMessage.match(message, {
			Unpin: ({ chat, turn }) =>
				$.run(
					PinBotReply.make({ chat, turn, pinned: false }).pipe(
						Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }),
					),
				),
			// shut, it keeps nothing: the next one starts blank. Not while a group is being made
			ChangedOpen: ({ open }) => (isBusy($.model.asked) ? $.model : $.evolve({ open, ...BLANK })),
			ToggledBot: ({ bot, on }) =>
				$.evolve({
					chosen: (chosen) => [...chosen.filter((each) => each !== bot), ...(on ? [bot] : [])],
					// a bot taken out leads nothing
					lead: (lead) => (lead === bot ? null : lead),
					asked: IDLE,
				}),
			TypedTitle: ({ value }) => $.evolve({ title: value, asked: IDLE }),
			PickedLead: ({ value }) => $.evolve({ lead: value }),
			ClickedBegin: () => {
				const { chosen } = $.model
				if (isBusy($.model.asked) || chosen.length === 0) {
					return $.model
				}
				// one bot: its conversation, begun by its first words on its page
				if (chosen.length === 1) {
					const bot = chosen[0] ?? ""
					const chats = Option.getOrUndefined(stillOpen($.queries.chats)) ?? []
					const conversation = chats.find((chat) => chat.bot === bot && chat.main === true)
					return $.evolve({ open: false, ...BLANK }).run(
						(conversation === undefined
							? Router.push(AppRoute, AppRoute.HostedBot({ params: { id: bot } }))
							: Router.push(AppRoute, AppRoute.BotChat({ params: { id: conversation.id } }))
						).pipe(Command.asNoop),
					)
				}
				// a group is made of the person's own bots: a teammate's shared one is talked to alone
				const sharedIds = new Set(
					(Option.getOrUndefined(stillOpen($.queries.shared)) ?? []).map((bot) => bot.id),
				)
				if (chosen.some((bot) => sharedIds.has(bot))) {
					return $.evolve({ asked: ended(SHARED_ALONE) })
				}
				// no name typed: the bots' own, as a conversation is named in any messaging app
				const typed = $.model.title.trim()
				const mine = Option.getOrUndefined(stillOpen($.queries.bots)) ?? []
				const title =
					typed !== ""
						? typed
						: chosen
								.map((id) => mine.find((bot) => bot.id === id)?.name ?? "")
								.filter((name) => name !== "")
								.join(", ")
								.slice(0, GROUP_TITLE_MOST)
				if (title === "") {
					return $.evolve({ asked: ended("Give the conversation a name.") })
				}
				if (chosen.length > GROUP_MEMBERS_MOST) {
					return $.evolve({
						asked: ended(`A conversation is at most ${GROUP_MEMBERS_MOST} of your bots.`),
					})
				}
				const lead = $.model.lead ?? chosen[0] ?? ""
				return $.evolve({ asked: BUSY }).run(
					MakeGroup.make({ title, bots: chosen, lead }).pipe(
						Command.match({
							onSuccess: (id: string) => SidebarMessage.SucceededMakeGroup({ id }),
							onFailure: (error: string) => SidebarMessage.FailedMakeGroup({ error }),
						}),
					),
				)
			},
			// made, it opens, as a bot just made does
			SucceededMakeGroup: ({ id }) =>
				$.evolve({ open: false, ...BLANK }).run(
					Router.push(AppRoute, AppRoute.BotGroup({ params: { id } })).pipe(Command.asNoop),
				),
			FailedMakeGroup: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: keptDrawn((h, model) => {
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const shared = Option.getOrElse(stillOpen(h.queries.shared), () => [])
		const chats = Option.getOrElse(stillOpen(h.queries.chats), () => [])
		const people = Option.getOrElse(stillOpen(h.queries.people), () => [])
		const muted = Option.getOrElse(stillOpen(h.queries.muted), () => [])
		const listed = Option.getOrUndefined(stillOpen(h.queries.groups))
		const { sections, places } = Option.getOrElse(stillOpen(h.queries.places), () => NOWHERE)
		const placeOf = new Map(places.map(({ item, section }) => [item, section]))
		const standsIn = (item: string): RowPlace => {
			const section = placeOf.get(item)
			return section === undefined
				? { _tag: "Listed" }
				: section === null
					? { _tag: "Pinned" }
					: { _tag: "Sectioned", section }
		}
		const now = nowOf(h)
		// every bot a row can name, by its doing: the faces and the previews read from this
		const listedBots = new Map(
			[...botsListed(bots, chats, now, muted), ...botsListed(shared, chats, now, muted)].map(
				(one) => [one.bot.id, one],
			),
		)
		const named = (owner: string) =>
			`${people.find((one) => one.email === owner)?.name ?? "A teammate"}'s`

		/** A bot's face: one, or its teammates' named as theirs, stacked. */
		const facesOf = (listed: BotListed) =>
			h.span
				.attrs(sx(styles.face, styles.faces))
				.children(BotFace(h, { bot: listed.bot, doing: listed.doing, now, style: styles.face }))

		/** A conversation's row: its faces, its name, its last words, its dot, its menu. */
		const row = (
			at: { readonly item: string; readonly href: string; readonly current: boolean },
			faces: ReturnType<typeof facesOf>,
			title: string,
			preview: string,
			opts: {
				readonly unread?: boolean
				readonly tone?: "needs" | "bad"
				/** something was said in it to read again */
				readonly said: boolean
				/** left out for a conversation of several, which isn't muted */
				readonly muted?: boolean
			},
		) =>
			h.li.attrs(sx(styles.bot, stylex.defaultMarker())).children(
				h.a
					.attrs({
						href: at.href,
						"aria-current": at.current ? "page" : undefined,
						...sx(styles.botRow, at.current && sidebar.current),
					})
					.children(
						faces,
						h.span
							.attrs(sx(styles.words))
							.children(
								h.span
									.attrs(sx(styles.line))
									.children(
										h.span.attrs(sx(styles.name, opts.unread && styles.unread)).children(title),
										opts.muted === true && mutedMark(h),
										opts.unread &&
											h.span.attrs({ role: "img", "aria-label": "Unread", ...sx(styles.dot) }),
									),
								h.span
									.attrs(
										sx(
											styles.preview,
											styles.second,
											opts.tone === "needs" && styles.needs,
											opts.tone === "bad" && styles.bad,
										),
									)
									.children(preview),
							),
					),
				// pins, sections, mute and unread are a member's to set
				!lookingOf(h) &&
					h.div.attrs(sx(styles.menu)).children(
						RowMenu(h, {
							key: `menu:${at.item}`,
							props: {
								item: at.item,
								name: title,
								place: standsIn(at.item),
								sections,
								readable: opts.said && opts.unread !== true && opts.muted !== true,
								open: at.current,
								...(opts.muted === undefined ? {} : { muted: opts.muted }),
							},
						}),
					),
			)

		// the conversations: a bot's, then several bots', newest first. A chat a group took as a
		// member's own is that conversation's lane, not one of its own: it is left out here.
		const taken = new Set(
			(listed?.groups ?? []).flatMap((group) =>
				group.members.flatMap((member) => (member.chat === null ? [] : [member.chat])),
			),
		)
		const conversations = [
			...chats
				.filter((chat) => chat.main === true && !taken.has(chat.id))
				.map((chat) => {
					const one = listedBots.get(chat.bot)
					const under = one === undefined ? undefined : elsewhere(one)
					const own = bots.some((each) => each.id === chat.bot)
					const title =
						one === undefined
							? chat.bot
							: own
								? one.bot.name
								: `${named(one.bot.owner)} ${one.bot.name}`
					return {
						item: chat.bot,
						unread: one?.unread === true,
						at: chat.updatedAt,
						row: () =>
							one === undefined
								? []
								: [
										row(
											{
												item: one.bot.id,
												href: botChatHref(chat.id),
												current: h.props.chat === chat.id,
											},
											facesOf(one),
											title,
											one.preview,
											{
												// the bot's, mute-aware: a conversation's own unread word, or
												// another chat's that shows as the way in under the row
												unread: one.unread,
												...(one.tone === "needs" || one.tone === "bad" ? { tone: one.tone } : {}),
												said: one.sessions.some((each) => each.run !== null),
												muted: one.muted,
											},
										),
										under !== undefined &&
											h.a
												.attrs({
													href: botChatHref(under.id),
													"aria-current": h.props.chat === under.id ? "page" : undefined,
													...sx(styles.asking, h.props.chat === under.id && sidebar.current),
												})
												.children(
													under.title ||
														(one.doing._tag === "NeedsYou"
															? "The session that waits"
															: "The session to read"),
												),
									],
					}
				}),
			// a bot with no conversation of its own yet is still a way in: its row opens its page,
			// and says as any conversation's row does when it has something unread to read
			...bots
				.filter((bot) => !chats.some((chat) => chat.main === true && chat.bot === bot.id))
				.map((bot) => {
					const one = listedBots.get(bot.id)
					const under = one === undefined ? undefined : elsewhere(one)
					return {
						item: bot.id,
						unread: one?.unread === true,
						at: one?.at ?? 0,
						row: () =>
							one === undefined
								? []
								: [
										row(
											{
												item: bot.id,
												href: hostedBotHref(bot.id),
												current: h.props.bot === bot.id,
											},
											facesOf(one),
											one.bot.name,
											one.preview,
											{
												unread: one.unread,
												...(one.tone === "needs" || one.tone === "bad" ? { tone: one.tone } : {}),
												said: one.sessions.some((each) => each.run !== null),
												muted: one.muted,
											},
										),
										under !== undefined &&
											h.a
												.attrs({
													href: botChatHref(under.id),
													"aria-current": h.props.chat === under.id ? "page" : undefined,
													...sx(styles.asking, h.props.chat === under.id && sidebar.current),
												})
												.children(under.title ?? "The session to read"),
									],
					}
				}),
			...(listed?.groups ?? []).map((group) => ({
				item: group.id,
				unread: groupUnread(group, muted),
				at: group.updatedAt,
				row: () => [
					row(
						{ item: group.id, href: botGroupHref(group.id), current: h.props.group === group.id },
						h.span.attrs(sx(styles.faces)).children(
							group.members.map((member, index) =>
								BotFace(h, {
									bot: { id: member.bot, emoji: member.emoji },
									size: "sm",
									state: standingFace(member),
									style: index > 0 ? styles.over : undefined,
								}),
							),
						),
						group.title,
						noteOf(group),
						{
							unread: groupUnread(group, muted),
							said: group.members.some((member) => member.chat !== null),
						},
					),
				],
			})),
		].sort((a, b) => b.at - a.at)
		const pinned = conversations.filter((each) => placeOf.get(each.item) === null)
		const placedIn = (section: string) =>
			conversations.filter((each) => placeOf.get(each.item) === section)
		const rest = conversations.filter((each) => !placeOf.has(each.item))
		const rowsOf = (label: string, given: typeof conversations) =>
			h.ul
				.attrs({ "aria-label": label, ...sx(styles.list) })
				.children(given.flatMap((each) => each.row()))

		const begin = Dialog(h, {
			key: "begin-conversation",
			open: model.open,
			onOpenChange: (open) => SidebarMessage.ChangedOpen({ open }),
			title: "New conversation",
			onSubmit: SidebarMessage.ClickedBegin(),
			trigger: (parts) =>
				parts
					.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newConversation }))
					.children(FrameIcon(h, "plus"), "New conversation"),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.fields)).children(
					h.p
						.attrs(sx(styles.preview))
						.children("One bot to talk to, or two or more of yours together."),
					model.chosen.length >= 2 &&
						FormField(h, { id: "begin-title", label: "Name" }, (attrs) =>
							Input(h, { size: "sm" })
								.attrs({
									...attrs,
									maxLength: String(GROUP_TITLE_MOST),
									placeholder: "The bots' names, or a name of your own",
									autofocus: "",
								})
								.value(model.title)
								.on("input", ({ value }) => SidebarMessage.TypedTitle({ value })),
						),
					FormField(h, { id: "begin-bots", label: "Its bots", group: true }, (attrs) =>
						h.div.attrs({ ...attrs, role: "group", ...sx(styles.picks) }).children(
							// yours, together or alone; a teammate's shared bot, alone: choosing one holds the
							// others back, and choosing others holds it back
							[
								...bots.filter(canJoin).map((bot) => ({ bot, own: true })),
								...shared.filter(canJoin).map((bot) => ({ bot, own: false })),
							].map(({ bot, own }) => {
								const chosenShared = shared.some((one) => model.chosen.includes(one.id))
								const held = own ? chosenShared : model.chosen.some((id) => id !== bot.id)
								return h.div
									.key(bot.id)
									.attrs(sx(styles.pick))
									.children(
										Checkbox(h, {
											key: `pick:${bot.id}`,
											checked: model.chosen.includes(bot.id),
											disabled: held,
											label: own ? bot.name : `${bot.name} (${named(bot.owner)})`,
											mark: BotFace(h, { bot, size: "sm" }),
											onToggle: (on) => SidebarMessage.ToggledBot({ bot: bot.id, on }),
										}),
									)
							}),
							shared.some(canJoin) && h.p.attrs(sx(styles.preview)).children(SHARED_ALONE),
						),
					),
					model.chosen.length >= 2 &&
						FormField(
							h,
							{
								id: "begin-lead",
								label: "Lead",
								description: "Answers when you name no one.",
							},
							(attrs) =>
								Select(h, { size: "sm" })
									.attrs(attrs)
									.value(
										model.lead !== null && model.chosen.includes(model.lead)
											? model.lead
											: (model.chosen[0] ?? ""),
									)
									.on("change", ({ value }) => SidebarMessage.PickedLead({ value }))
									.children(
										model.chosen.map((id) =>
											h.option
												.key(id)
												.attrs({ value: id })
												.children(bots.find((bot) => bot.id === id)?.name ?? "A bot"),
										),
									),
						),
					failureOf(model.asked) !== null &&
						InlineNotice(h, { tone: "danger", text: failureOf(model.asked) ?? "" }),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", SidebarMessage.ChangedOpen({ open: false }))
					.children("Cancel"),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(isBusy(model.asked) || model.chosen.length === 0)
					.children(
						isBusy(model.asked)
							? "Making…"
							: model.chosen.length === 1
								? "Open chat"
								: "Begin together",
					),
			],
		})

		const pins = Option.getOrElse(stillOpen(h.queries.pins), () => [])
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Bots"),
			sidebarLink(h, {
				href: AppRoute.BotsYours.href(),
				current: h.props.page === "new",
				icon: "bot",
				// the page it opens, by its name: the list below is that page's bots
				label: "Your bots",
			}),
			!lookingOf(h) &&
				(!(AsyncResult.isSuccess(h.queries.bots) && AsyncResult.isSuccess(h.queries.shared)) ||
					bots.some(canJoin) ||
					shared.some(canJoin)) &&
				begin,
			h.nav.attrs({ "aria-label": "Conversations", ...sx(styles.scroll) }).children(
				pins.length > 0 &&
					h.details.children(
						h.summary.attrs(sx(styles.none)).children("Pinned replies · " + pins.length),
						pins.map(({ chat, turn, title }, i) =>
							h.div
								.key(chat + ":" + turn)
								.children(
									title === null
										? h.span.children("Unavailable reply")
										: ButtonLink(
												h,
												AppRoute.BotChat.href({ params: { id: chat }, search: { turn } }),
												{ size: "sm", emphasis: "ghost" },
											).children((title || "Chat") + " · " + (i + 1)),
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", SidebarMessage.Unpin({ chat, turn }))
										.children("Unpin"),
								),
						),
					),
				pinned.length > 0 &&
					h.section
						.attrs({ "aria-label": "Pinned", ...sx(styles.group) })
						.children(
							h.h3.attrs(sx(sidebar.groupName)).children("Pinned"),
							rowsOf("Pinned conversations", pinned),
						),
				sections.map(({ id, name, folded }) => {
					const inIt = placedIn(id)
					return h.section
						.key(id)
						.attrs({ "aria-label": name, ...sx(styles.group) })
						.children(
							SectionHead(h, {
								key: `section:${id}`,
								props: {
									id,
									name,
									folded,
									ids: sections.map((each) => each.id),
									unread: inIt.some((each) => each.unread),
								},
							}),
							!folded && rowsOf(`Conversations in ${name}`, inIt),
						)
				}),
				// named once something stands over it
				(pinned.length > 0 || sections.length > 0) &&
					rest.length > 0 &&
					h.h3.attrs(sx(sidebar.groupName)).children("Recent"),
				rowsOf("Conversations", rest),
				// the list's own rows, in outline, while what makes them is read: not a bare column until the
				// conversation opens
				conversations.length === 0 &&
					!(readOf(h.queries.chats) && readOf(h.queries.bots)) &&
					SkeletonList(h, { label: "Reading your conversations", shape: "rows", count: 4 }),
				// said once the reads are in, not while they load
				conversations.length === 0 &&
					AsyncResult.isSuccess(h.queries.chats) &&
					AsyncResult.isSuccess(h.queries.bots) &&
					!AsyncResult.isInitial(h.queries.shared) &&
					h.p
						.attrs({ role: "status", ...sx(styles.none) })
						.children(
							shared.length === 0
								? "No bots yet. Make one in Your bots."
								: "No conversations yet. Start one with New conversation.",
						),
			),
			h.nav.attrs({ "aria-label": "All bots", ...sx(styles.foot) }).children(
				sidebarLink(h, {
					href: AppRoute.BotsActivity.href(),
					current: h.props.page === "activity",
					icon: "clock",
					label: "Activity",
				}),
				sidebarLink(h, {
					href: AppRoute.BotsLibrary.href(),
					current: h.props.page === "files",
					icon: "files",
					label: "Saved files",
				}),
				sidebarLink(h, {
					href: AppRoute.BotsConnections.href(),
					current: h.props.page === "connections",
					icon: "plug",
					label: "Connections",
				}),
			),
		)
	}),
})
