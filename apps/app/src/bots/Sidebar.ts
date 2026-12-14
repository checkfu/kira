import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { chatLifeOf } from "@kira/board/HostedBots"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ageOf } from "../Code.ts"
import { SHOWN } from "../CodeRows.ts"
import type { Standing } from "../CodeRows.ts"
import { BotChatsMine, HostedBots, HostedBotsShared, People } from "../Kira.ts"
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
import { text } from "../text.stylex.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { WorkspaceGlyph } from "../ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceStatus } from "../ui/uicontext/components/WorkspaceList.ts"

// The Bots sidebar: a way to make a bot, then your bots, then the bots teammates share with you. Each bot is a row with its face, its name
// and what it last did; a plus beside it starts a session with it. The bot that is open shows the
// sessions you have had with it under its name. At the foot, the pages about every bot in the
// workspace: what they changed, which are connected, and, folded under Operator, what was refused.

/** The most sessions shown under the open bot: the rest are on the bot's own page. */
export const SESSIONS_SHOWN = 8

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
	empty: { margin: 0, padding: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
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
		minHeight: 44,
		paddingBlock: 4,
		paddingInlineStart: 6,
		paddingInlineEnd: 36,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	face: {
		flexShrink: 0,
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		borderRadius: 8,
		backgroundColor: color.selected,
		fontSize: 16,
		lineHeight: 1,
	},
	words: { display: "flex", flexDirection: "column", minWidth: 0, flexGrow: 1, gap: 1 },
	line: { display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 },
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: text.base,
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
	bad: { color: color.danger },
	age: {
		flexShrink: 0,
		fontSize: font.meta,
		color: color.faint,
		fontVariantNumeric: "tabular-nums",
	},
	// starts a session with the bot: over the row's end, a target of its own
	plus: {
		position: "absolute",
		insetBlockStart: 8,
		insetInlineEnd: 4,
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		borderRadius: 6,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.selected },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	sessions: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		paddingInlineStart: 18,
		listStyle: "none",
	},
	session: { fontWeight: 400 },
	mark: { flexShrink: 0, display: "grid", placeItems: "center", width: 14, height: 14 },
	title: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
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
	/** when it last moved, as epoch milliseconds; null with no session yet */
	readonly at: number | null
}

/**
 * Your bots as the sidebar lists them, in the order given. A bot says first what needs its person
 * (it could not be made, a session waits on them), then what it is doing, then what it last did.
 */
export const botsListed = (
	bots: ReadonlyArray<HostedBot>,
	chats: ReadonlyArray<BotChat>,
): ReadonlyArray<BotListed> =>
	bots.map((bot) => {
		const sessions = chats.filter((chat) => chat.bot === bot.id)
		// the sessions its list shows speak for it: an old one far down the bot's own page does not
		const stands = sessions.slice(0, SESSIONS_SHOWN).map(sessionStanding)
		const at = sessions[0]?.updatedAt ?? null
		const say = (preview: string, tone: BotListed["tone"] = "plain"): BotListed => ({
			bot,
			sessions,
			preview,
			tone,
			at,
		})
		if (bot.state === "failed") {
			return say("Needs a look", "bad")
		}
		if (stands.some((each) => each?.status === "waiting")) {
			return say("Needs you", "needs")
		}
		if (stands.some((each) => each?.status === "running" || each?.status === "setup")) {
			return say("Working")
		}
		if (bot.paused) {
			return say("Paused")
		}
		return say(sessions[0]?.title || "No chats yet")
	})

const BotsSidebarMessage = UiSchema.TaggedEnum({
	/** Operator's name pressed: its pages shown, or folded away */
	ToggledOperator: {},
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
		page: Schema.NullOr(Schema.Literals(["new", "changes", "refused", "connected", "connections"])),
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
	},
}).make({
	init: () => ({ operator: null }),
	update: ($, message) =>
		BotsSidebarMessage.match(message, {
			ToggledOperator: () =>
				$.evolve({
					operator: toggledShelf(shelfShown($.model.operator, $.props.page === "refused")),
				}),
		}),
	view: (h, model) => {
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const shared = Option.getOrElse(AsyncResult.value(h.queries.shared), () => [])
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const now = nowOf(h)
		// the open bot: the one whose page is open, or the one the open session is with
		const open = h.props.bot ?? chats.find((chat) => chat.id === h.props.chat)?.bot ?? null
		/** A bot's row, named as given, and the sessions under it when it is the open one. */
		const row = ({ bot, sessions, preview, tone, at }: BotListed, title: string) =>
			h.li
				.key(bot.id)
				.attrs(sx(styles.bot))
				.children(
					h.a
						.attrs({
							href: hostedBotHref(bot.id),
							"aria-current": h.props.bot === bot.id ? "page" : undefined,
							...sx(styles.botRow, h.props.bot === bot.id && sidebar.current),
						})
						.children(
							h.span.attrs({ "aria-hidden": "true", ...sx(styles.face) }).children(bot.emoji),
							h.span
								.attrs(sx(styles.words))
								.children(
									h.span
										.attrs(sx(styles.line))
										.children(
											h.span.attrs(sx(styles.name)).children(title),
											at !== null && h.span.attrs(sx(styles.age)).children(ageOf(at, now)),
										),
									h.span
										.attrs(
											sx(
												styles.preview,
												tone === "needs" && styles.needs,
												tone === "bad" && styles.bad,
											),
										)
										.children(preview),
								),
						),
					h.a
						.attrs({
							href: hostedBotHref(bot.id),
							"aria-label": `New chat with ${bot.name}`,
							title: "New chat",
							...sx(styles.plus),
						})
						.children(FrameIcon(h, "plus", 15)),
					open === bot.id &&
						sessions.length > 0 &&
						h.ul.attrs({ "aria-label": `Chats with ${bot.name}`, ...sx(styles.sessions) }).children(
							sessions.slice(0, SESSIONS_SHOWN).map((chat) => {
								const stands = sessionStanding(chat)
								return h.li.key(chat.id).children(
									h.a
										.attrs({
											href: botChatHref(chat.id),
											"aria-current": h.props.chat === chat.id ? "page" : undefined,
											...sx(
												sidebar.link,
												styles.session,
												h.props.chat === chat.id && sidebar.current,
											),
										})
										.children(
											h.span
												.attrs(sx(styles.mark))
												// a resting chat has no mark: the empty place keeps the titles in line
												.children(stands !== null && WorkspaceGlyph(h, stands.status)),
											h.span.attrs(sx(styles.title)).children(chat.title || "Chat"),
											h.span
												.attrs(sx(styles.age))
												.children(stands?.words ?? ageOf(chat.updatedAt, now)),
										),
								)
							}),
							sessions.length > SESSIONS_SHOWN &&
								h.li.key(":all").children(
									h.a
										// they are on the bot's own page: there, the link says it is the page open
										.attrs({
											href: hostedBotHref(bot.id),
											"aria-current": h.props.bot === bot.id ? "page" : undefined,
											...sx(
												sidebar.link,
												styles.session,
												h.props.bot === bot.id && sidebar.current,
											),
										})
										.children(`All ${sessions.length} chats`),
								),
						),
				)
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Bots"),
			sidebarLink(h, {
				href: AppRoute.print(AppRoute.BotsYours()),
				current: h.props.page === "new",
				icon: "pencil",
				// the page it opens, by its name: the list below is that page's bots
				label: "Your bots",
			}),
			h.nav.attrs({ "aria-label": "Your bots", ...sx(styles.scroll) }).children(
				bots.length === 0 &&
					AsyncResult.isSuccess(h.queries.bots) &&
					h.p.attrs(sx(styles.empty)).children("No bots that live in Kira yet. Make one to start."),
				h.ul
					.attrs(sx(styles.list))
					.children(botsListed(bots, chats).map((listed) => row(listed, listed.bot.name))),
				// a teammate's bot is theirs to change: here to chat with, named as whose it is ("Ben's
				// Rex"), so it is not read as one of the reader's own of the same name
				shared.length > 0 && h.h3.attrs(sx(sidebar.groupName)).children("Shared with you"),
				shared.length > 0 &&
					h.ul
						.attrs({ "aria-label": "Shared with you", ...sx(styles.list) })
						.children(
							botsListed(shared, chats).map((listed) =>
								row(
									listed,
									`${people.find((one) => one.email === listed.bot.owner)?.name ?? "A teammate"}'s ${listed.bot.name}`,
								),
							),
						),
			),
			h.nav.attrs({ "aria-label": "All bots", ...sx(styles.foot) }).children(
				sidebarLink(h, {
					href: AppRoute.print(AppRoute.Bots()),
					current: h.props.page === "changes",
					icon: "clock",
					label: "Sessions",
				}),
				sidebarLink(h, {
					href: AppRoute.print(AppRoute.BotsConnected()),
					current: h.props.page === "connected",
					icon: "plug",
					// the two are named for what each lists: apps that act here as bots, and the tools bots call in other apps
					label: "Connected apps",
				}),
				sidebarLink(h, {
					href: AppRoute.print(AppRoute.BotsConnections()),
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
							href: AppRoute.print(AppRoute.BotsRefused()),
							current: h.props.page === "refused",
							mark: sidebarIcon(h, "alert"),
						},
					],
				}),
			),
		)
	},
})
