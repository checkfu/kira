import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { chatLifeOf } from "@kira/board/HostedBots"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ageOf } from "../Code.ts"
import { SHOWN } from "../CodeRows.ts"
import type { Standing } from "../CodeRows.ts"
import { mutedMark } from "../ChannelMark.ts"
import { BotChatsMine, BotsMuted, HostedBots, HostedBotsShared, MuteBot, People } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { AppRoute, botChatHref, hostedBotHref } from "../routes.ts"
import {
	Shelf,
	shelfShown,
	sidebar,
	sidebarHeading,
	sidebarIcon,
	sidebarLink,
	sidebarShelf,
	toggledShelf,
} from "../Sidebar.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import type { WorkspaceStatus } from "../ui/uicontext/components/WorkspaceList.ts"
import { botDoing, CHATS_SPEAKING, doingWords } from "./Doing.ts"
import type { BotDoing } from "./Doing.ts"
import { BotFace } from "./Face.ts"

// The Bots sidebar: a way to make a bot, then the bots that need you, those at work, the rest of
// yours, and the rest teammates share with you. Each bot is a row with its face, its name
// and what it last did, a dot while it said something its reader has not opened, and a bell that
// mutes it. At the foot, the pages about every bot in the
// workspace: what they changed, which are connected, and, folded under Operator, what was refused.

/** The most sessions shown under the open bot: the rest are on the bot's own page. */
export const SESSIONS_SHOWN = CHATS_SPEAKING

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
	// the same quiet line every sidebar says when it has nothing to list
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	// a bot: its row, and a plus beside it that the row leaves room for
	bot: { position: "relative", display: "flex", flexDirection: "column", gap: 2 },
	botRow: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: density.header,
		paddingBlock: 4,
		paddingInlineStart: 6,
		paddingInlineEnd: 6,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	face: { flexShrink: 0, width: 28, height: 28 },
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
	// the bell's room, beside the second line
	second: { marginInlineEnd: 22 },
	unread: { fontWeight: 650 },
	dot: {
		flexShrink: 0,
		alignSelf: "center",
		width: 7,
		height: 7,
		borderRadius: 999,
		backgroundColor: color.accent,
	},
	// shown on the row it is for; always where nothing hovers, and while the bot is muted
	bell: {
		position: "absolute",
		insetBlockStart: 20,
		insetInlineEnd: 3,
		width: 22,
		height: 22,
		minHeight: 0,
		color: color.faint,
		opacity: {
			default: 1,
			"@media (hover: hover) and (pointer: fine)": {
				default: 0,
				":focus-visible": 1,
				[stylex.when.ancestor(":hover")]: 1,
				[stylex.when.ancestor(":has(:focus-visible)")]: 1,
			},
		},
	},
	bellKept: { opacity: 1 },
	// under the bot's name, past its face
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
})

/** A standing's mark and words, as Code's list has them. */
const said = (standing: Standing) => ({
	status: SHOWN[standing].status,
	words: SHOWN[standing].word,
})

/**
 * How a session stands, as the list's marks say it: the marks and words Code's list uses
 * (CodeRows.ts), so a session reads one way wherever it is listed. Null when it rests and
 * nothing needs saying.
 */
export const sessionStanding = (
	chat: Pick<BotChat, "run" | "failure" | "standing">,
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

/**
 * Your bots as the sidebar lists them, in the order given. A bot says first what needs its person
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
			preview: doingWords(doing, now) ?? (sessions[0]?.title || "No chats yet"),
			tone: TONES[doing._tag],
			doing,
			at: sessions[0]?.updatedAt ?? null,
			muted: muted.includes(bot.id),
			unread: !muted.includes(bot.id) && sessions.some(isUnread),
		}
	})

/** A session that said something its reader has not opened: never one that is at work again. */
const isUnread = (chat: BotChat) =>
	typeof chat.unreadAt === "number" && chatLifeOf(chat)._tag === "Resting"

/** A bot in the sidebar, by the name it is listed under. */
export interface BotNamed {
	readonly listed: BotListed
	readonly title: string
}

/**
 * The sidebar's groups, in the order a person deals with them: the bots that wait on them, then
 * those at work, whoever's each is; then the rest of their own, and of those shared with them. A
 * bot is in one group, by the state its face shows. One's own at rest have no name over them while
 * no bot needs anyone or works.
 */
export const botGroups = (
	yours: ReadonlyArray<BotNamed>,
	shared: ReadonlyArray<BotNamed>,
): ReadonlyArray<{ readonly name: string | null; readonly bots: ReadonlyArray<BotNamed> }> => {
	const is = (tag: BotDoing["_tag"]) => (each: BotNamed) => each.listed.doing._tag === tag
	const rest = (each: BotNamed) => !is("NeedsYou")(each) && !is("Working")(each)
	const all = [...yours, ...shared]
	const needs = all.filter(is("NeedsYou"))
	const working = all.filter(is("Working"))
	return [
		{ name: "Needs you", bots: needs },
		{ name: "Working", bots: working },
		{ name: needs.length + working.length === 0 ? null : "Idle", bots: yours.filter(rest) },
		{ name: "Shared with you", bots: shared.filter(rest) },
	].filter((group) => group.bots.length > 0)
}

/** A session that waits on its person, other than the conversation the bot's row opens. */
export const askingElsewhere = ({ sessions, doing }: BotListed): BotChat | undefined =>
	doing._tag === "NeedsYou" &&
	!sessions.some((chat) => chat.main === true && chatLifeOf(chat)._tag === "Waiting")
		? sessions.find((chat) => chatLifeOf(chat)._tag === "Waiting")
		: undefined

/**
 * The session to show under a bot's row, when what its row tells of is not in the conversation the
 * row opens: the one that waits on its person, or else the newest they have not read.
 */
export const elsewhere = (listed: BotListed): BotChat | undefined =>
	askingElsewhere(listed) ??
	(listed.unread && !listed.sessions.some((chat) => chat.main === true && isUnread(chat))
		? listed.sessions.find(isUnread)
		: undefined)

const BotsSidebarMessage = UiSchema.TaggedEnum({
	/** Operator's name pressed: its pages shown, or folded away */
	ToggledOperator: {},
	/** a bot's bell pressed: mute it, or stop */
	PressedMute: { id: Schema.String, on: Schema.Boolean },
})

export const BotsSidebar = Html.component({
	name: "BotsSidebar",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		/** the bot whose own page is open, if one is */
		bot: Schema.NullOr(Schema.String),
		/** the open session, if one is */
		chat: Schema.NullOr(Schema.String),
		/** which of the section's other pages is open, if one is */
		page: Schema.NullOr(
			Schema.Literals([
				"new",
				"changes",
				"refused",
				"connected",
				"connections",
				"groups",
				"skills",
			]),
		),
	}),
	model: Schema.Struct({
		/**
		 * Operator as its person last set it: null until they press it. A sidebar kept in the
		 * browser's history by an earlier build has none: as if never pressed
		 */
		operator: Schema.NullOr(Shelf).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: BotsSidebarMessage,
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		chats: { query: BotChatsMine, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		muted: { query: BotsMuted, args: () => ({}) },
	},
}).make({
	init: () => ({ operator: null }),
	update: ($, message) =>
		BotsSidebarMessage.match(message, {
			ToggledOperator: () =>
				$.evolve({
					operator: toggledShelf(shelfShown($.model.operator, $.props.page === "refused")),
				}),
			PressedMute: ({ id, on }) =>
				$.set($.model).run(
					// the bell shows what the server keeps: one that could not be kept is as it was
					MuteBot.make({ id, on }).pipe(
						Command.match({
							onSuccess: () => Component.noop,
							onFailure: () => Component.noop,
						}),
					),
				),
		}),
	view: (h, model) => {
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const shared = Option.getOrElse(AsyncResult.value(h.queries.shared), () => [])
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const muted = Option.getOrElse(AsyncResult.value(h.queries.muted), () => [])
		const now = nowOf(h)
		/**
		 * A bot's row, named as given: it opens the person's conversation with it, once there is one,
		 * and its page, where the first message makes it, until then.
		 */
		const row = (listed: BotListed, title: string) => {
			const { bot, sessions, preview, tone, doing, at } = listed
			const under = elsewhere(listed)
			const conversation = sessions.find((chat) => chat.main === true)
			const current =
				h.props.bot === bot.id || (conversation !== undefined && h.props.chat === conversation.id)
			return h.li
				.key(bot.id)
				.attrs(sx(styles.bot, stylex.defaultMarker()))
				.children(
					h.a
						.attrs({
							href:
								conversation === undefined ? hostedBotHref(bot.id) : botChatHref(conversation.id),
							"aria-current": current ? "page" : undefined,
							...sx(styles.botRow, current && sidebar.current),
						})
						.children(
							BotFace(h, { bot, doing, now, style: styles.face }),
							h.span
								.attrs(sx(styles.words))
								.children(
									h.span
										.attrs(sx(styles.line))
										.children(
											h.span.attrs(sx(styles.name, listed.unread && styles.unread)).children(title),
											listed.unread &&
												h.span.attrs({ role: "img", "aria-label": "Unread", ...sx(styles.dot) }),
											at !== null && h.span.attrs(sx(styles.age)).children(ageOf(at, now)),
										),
									h.span
										.attrs(
											sx(
												styles.preview,
												styles.second,
												tone === "needs" && styles.needs,
												tone === "bad" && styles.bad,
											),
										)
										.children(preview),
								),
						),
					Button(h, {
						size: "sm",
						emphasis: "ghost",
						iconOnly: true,
						style: [styles.bell, listed.muted && styles.bellKept],
					})
						.attrs({
							"aria-label": `${listed.muted ? "Unmute" : "Mute"} ${title}`,
							title: listed.muted
								? "Muted: it tells you only when it needs you"
								: "Mute: it tells you only when it needs you",
						})
						.on("click", BotsSidebarMessage.PressedMute({ id: bot.id, on: !listed.muted }))
						.children(listed.muted ? mutedMark(h) : FrameIcon(h, "bell", 13)),
					// the row opens the conversation; what it tells of may be another session, a task's say
					under !== undefined &&
						h.a
							.attrs({
								href: botChatHref(under.id),
								"aria-current": h.props.chat === under.id ? "page" : undefined,
								...sx(styles.asking, h.props.chat === under.id && sidebar.current),
							})
							.children(
								under.title ||
									(doing._tag === "NeedsYou" ? "The session that waits" : "The session to read"),
							),
				)
		}
		const groups = botGroups(
			botsListed(bots, chats, now, muted).map((listed) => ({ listed, title: listed.bot.name })),
			// a teammate's bot is theirs to change: here to chat with, named as whose it is ("Ben's
			// Rex"), so it is not read as one of the reader's own of the same name
			botsListed(shared, chats, now, muted).map((listed) => ({
				listed,
				title: `${people.find((one) => one.email === listed.bot.owner)?.name ?? "A teammate"}'s ${listed.bot.name}`,
			})),
		)
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Bots"),
			sidebarLink(h, {
				href: AppRoute.BotsYours.href(),
				current: h.props.page === "new",
				icon: "bot",
				// the page it opens, by its name: the list below is that page's bots
				label: "Your bots",
			}),
			sidebarLink(h, {
				href: AppRoute.BotsGroups.href(),
				current: h.props.page === "groups",
				icon: "people",
				label: "Groups",
			}),
			sidebarLink(h, {
				href: AppRoute.print(AppRoute.BotsSkills()),
				current: h.props.page === "skills",
				icon: "doc",
				label: "Skills",
			}),
			h.nav.attrs({ "aria-label": "Your bots", ...sx(styles.scroll) }).children(
				groups.flatMap(({ name, bots: these }) => [
					...(name === null
						? []
						: [h.h3.key(`:${name}`).attrs(sx(sidebar.groupName)).children(name)]),
					h.ul
						.key(`:list:${name ?? ""}`)
						.attrs({ ...(name === null ? {} : { "aria-label": name }), ...sx(styles.list) })
						.children(these.map(({ listed, title }) => row(listed, title))),
				]),
			),
			h.nav.attrs({ "aria-label": "All bots", ...sx(styles.foot) }).children(
				sidebarLink(h, {
					href: AppRoute.Bots.href(),
					current: h.props.page === "changes",
					icon: "clock",
					label: "Sessions",
				}),
				sidebarLink(h, {
					href: AppRoute.BotsConnected.href(),
					current: h.props.page === "connected",
					icon: "plug",
					// the two are named for what each lists: apps that act here as bots, and the tools bots call in other apps
					label: "Connected apps",
				}),
				sidebarLink(h, {
					href: AppRoute.BotsConnections.href(),
					current: h.props.page === "connections",
					icon: "link",
					label: "Tools from other apps",
				}),
				// what the workspace's operator reads, not every member: folded until wanted
				sidebarShelf(h, {
					name: "Operator",
					shelf: shelfShown(model.operator, h.props.page === "refused"),
					onToggle: BotsSidebarMessage.ToggledOperator(),
					rows: [
						{
							id: "refused",
							title: "Refused",
							href: AppRoute.BotsRefused.href(),
							current: h.props.page === "refused",
							mark: sidebarIcon(h, "alert"),
						},
					],
				}),
			),
		)
	},
})
