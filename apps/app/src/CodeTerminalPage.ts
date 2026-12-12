import type { CodeSession } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel } from "./Code.ts"
import type { Failure } from "./kira/Client.ts"
import { mayMove } from "./CodeRows.ts"
import {
	BotNames,
	Bots,
	Channels,
	CodeGet,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	People,
	PostMessage,
	prefixShown,
	Projects,
} from "./Kira.ts"
import { issueKey } from "./Issue.ts"
import {
	AppRoute,
	channelHref,
	codeSessionHref,
	docHref,
	issueHref,
	projectHref,
	rowHref,
} from "./routes.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { LineState, TerminalView } from "./Terminal.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { terminal } from "./terminal.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A Code session on a person's machine: its terminal, as it is there. Its owner types in it;
// everyone else in the workspace watches.

/** A page as narrow as a phone. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	page: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr)",
		// the terminal is as wide as the page, never the page as wide as the terminal
		gridTemplateColumns: "minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	header: {
		display: "flex",
		alignItems: "center",
		columnGap: space.md,
		// on a narrow page the title takes a line and who runs it the next
		flexWrap: { default: "nowrap", [NARROW]: "wrap" },
		height: { default: 44, [NARROW]: "auto" },
		paddingBlock: { default: 0, [NARROW]: space.sm },
		rowGap: space.xs,
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	title: {
		margin: 0,
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		minWidth: 0,
		// the title keeps its width, up to half the line; the byline beside it is what shortens
		flexShrink: { default: 0, [NARROW]: 1 },
		maxInlineSize: { default: "50%", [NARROW]: "none" },
		flexBasis: { default: "auto", [NARROW]: "100%" },
	},
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		paddingInline: space.sm,
		height: 22,
		borderRadius: corner.tag,
		fontSize: font.meta,
		color: color.muted,
		backgroundColor: color.raised,
		textDecoration: "none",
	},
	grow: { flexGrow: 1, display: { default: "block", [NARROW]: "none" } },
	byline: {
		// the byline gives way before the title does: it can be a long line once someone asked for the session
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		fontSize: font.meta,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	person: { color: color.fg, fontWeight: 500 },
	asked: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
	// where it was talked about: one quiet line under the header, which scrolls sideways before it wraps
	discussed: {
		display: "flex",
		alignItems: "center",
		columnGap: space.md,
		paddingBlock: space.xs,
		paddingInline: space.xl,
		overflowX: "auto",
		whiteSpace: "nowrap",
		fontSize: font.meta,
		color: color.muted,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	dot: {
		inlineSize: 7,
		blockSize: 7,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	dotLive: { backgroundColor: color.success },
	body: {
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		backgroundColor: terminal.ground,
	},
	terminal: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
	},
	wait: {
		margin: "auto",
		maxInlineSize: 440,
		paddingInline: space.xl,
		textAlign: "center",
		fontSize: font.sm,
		lineHeight: 1.5,
		color: terminal.quiet,
	},
})

const TerminalPageMessage = UiSchema.TaggedEnum({
	LineChanged: { line: LineState },
	/** Say the session's address in this channel. */
	SharedIn: { channel: Schema.String },
	Shared: { channel: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	Navigated: {},
})

/** What to say of the line, in a few words. */
const lineWords = (line: LineState | null, mine: boolean, machine: string) => {
	if (line === null) {
		return "connecting"
	}
	if (line.ended !== null) {
		return "ended"
	}
	if (!line.online) {
		return `${machine} is offline`
	}
	return mine && line.steer ? "live, yours to type in" : "live, watching"
}

export const CodeTerminalPage = Html.component({
	name: "CodeTerminalPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		line: Schema.NullOr(LineState),
		/** whether this page has shown the terminal live: then its last screen stays when it ends */
		live: Schema.Boolean,
		/** the channel it is being shared in, while the message is on its way */
		sharing: Schema.Boolean,
		/** why it could not be shared, until the next try */
		shareError: Schema.NullOr(Schema.String),
	}),
	message: TerminalPageMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		machines: { query: Machines, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: a watcher reads which bot asked too
		named: { query: BotNames, args: () => ({}) },
		channels: { query: Channels, args: () => ({}) },
	},
}).make({
	init: () => ({ line: null, live: false, sharing: false, shareError: null }),
	update: ($, message) =>
		TerminalPageMessage.match(message, {
			LineChanged: ({ line }) =>
				$.evolve({ line, live: $.model.live || (line.online && line.ended === null) }),
			SharedIn: ({ channel }) => {
				const title = Option.getOrUndefined(AsyncResult.value($.queries.detail))?.session.title
				return $.model.sharing || title === undefined
					? $.model
					: $.evolve({ sharing: true, shareError: null }).run(
							PostMessage.make({
								message: {
									homeType: "channel",
									home: channel,
									// its name and its address: the address draws as the session's chip
									body: `${title} ${codeSessionHref($.props.id)}`,
								},
							}).pipe(
								Command.match({
									onSuccess: () => TerminalPageMessage.Shared({ channel, error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										TerminalPageMessage.Shared({ channel: null, error: failureText(failure) }),
								}),
							),
						)
			},
			// said: the person is taken to where it was said, to add words of their own
			Shared: ({ channel, error }) =>
				channel === null
					? $.evolve({ sharing: false, shareError: error })
					: $.evolve({ sharing: false, shareError: null }).run(
							Router.push(AppRoute, AppRoute.Channel({ params: { id: channel } })).pipe(
								Command.as(TerminalPageMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	head: ($) => {
		const title = Option.getOrUndefined(AsyncResult.value($.queries.detail))?.session.title ?? ""
		return [Head.title(title === "" ? "Code" : title)]
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const card: CodeSession | undefined = Option.getOrUndefined(
			AsyncResult.value(h.queries.detail),
		)?.session
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === card?.machine,
		)
		const owner = Option.getOrElse(AsyncResult.value(h.queries.people), () => []).find(
			(each) => each.email === card?.owner,
		)
		const project =
			card?.project === null || card === undefined
				? undefined
				: liveProjectsOf(h.queries.projects).find((p) => p.id === card.project)
		const mine = card !== undefined && card.owner === me?.email
		const life = card?.life
		// the bot that asked for it, when one did: the first line of its history is by that bot
		const first = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.history.find(
			(line) => line.field === "created",
		)
		const asked =
			first === undefined || first.kind !== "agent"
				? undefined
				: (Option.getOrElse(AsyncResult.value(h.queries.named), () => []).find(
						(bot) => bot.id === first.by,
					)?.client ??
					Option.getOrElse(AsyncResult.value(h.queries.bots), () => []).find(
						(bot) => bot.id === first.by,
					)?.client ??
					"a bot")
		const from = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.asked ?? null
		// where it was talked about: each home once, the one it was named in latest first
		const prefix = prefixShown(h.queries.me)
		const homes = new Map<string, { readonly href: string; readonly words: string }>()
		for (const message of Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.discussed ??
			[]) {
			if (!homes.has(message.home)) {
				homes.set(
					message.home,
					message.homeNumber !== null
						? {
								href: issueHref(prefix, { number: message.homeNumber, title: message.homeTitle }),
								words: `${issueKey(prefix, { number: message.homeNumber })} ${message.homeTitle}`,
							}
						: message.homeType === "channel"
							? { href: channelHref(message.home), words: `# ${message.homeTitle}` }
							: message.homeType === "doc"
								? { href: docHref(message.home), words: message.homeTitle }
								: message.homeType === "row"
									? { href: rowHref(message.home), words: `A row of ${message.homeTitle}` }
									: { href: projectHref(message.home), words: message.homeTitle },
				)
			}
		}
		const channels = Option.getOrElse(AsyncResult.value(h.queries.channels), () => []).filter(
			(channel) => !channel.archived,
		)
		const machineName = machine?.name ?? "its machine"
		const up = model.line?.online ?? machine?.online === true
		const person =
			card === undefined ? "" : mine ? (me?.name ?? "You") : (owner?.name ?? card.owner)
		return h.div.attrs(sx(styles.page)).children(
			h.header.attrs(sx(styles.header)).children(
				h.h1.attrs(sx(styles.title)).children(card === undefined ? "Session" : card.title),
				project !== undefined &&
					h.a
						.attrs({ href: projectHref(project.id), ...sx(styles.chip) })
						.children(FrameIcon(h, "target", 12), project.title),
				h.span.attrs(sx(styles.grow)),
				card !== undefined &&
					h.span.attrs(sx(styles.byline)).children(
						h.span.attrs(sx(styles.person)).children(person),
						// "Ada, asked by Bea in # general through Claude, on Studio": the member who asked the bot, when one did
						from !== null && ", asked by ",
						from !== null &&
							(from.path === null
								? from.words
								: h.a.attrs({ href: from.path, ...sx(styles.asked) }).children(from.words)),
						`${asked === undefined ? "" : from === null ? `, asked by ${asked},` : ` through ${asked},`} on ${machineName}, ${life !== undefined && !mayMove(life) ? "ended" : lineWords(model.line, mine, machineName)}`,
					),
				card !== undefined &&
					h.span
						.attrs(sx(styles.chip))
						.children(
							h.span.attrs(sx(styles.dot, up && styles.dotLive)),
							harnessLabel(card.harness),
						),
				card !== undefined &&
					channels.length > 0 &&
					Menu(h, {
						key: "share",
						props: {
							label: "Share in chat",
							title: "Share in chat",
							emphasis: "ghost",
							size: "sm",
							entries: channels.map((channel) => ({
								_tag: "Item" as const,
								value: channel.id,
								label: `# ${channel.title}`,
							})),
						},
						onEmit: only({
							RequestedPick: ({ value }) => TerminalPageMessage.SharedIn({ channel: value }),
						}),
					}),
			),
			model.shareError !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.discussed) }).children(model.shareError),
			homes.size > 0 &&
				h.nav.attrs({ "aria-label": "Discussed in", ...sx(styles.discussed) }).children(
					h.span.children("Discussed in"),
					[...homes].map(([home, { href, words }]) =>
						h.a
							.key(home)
							.attrs({ href, ...sx(styles.asked) })
							.children(words),
					),
				),
			h.div.attrs(sx(styles.body)).children(
				card !== undefined && life?._tag === "NotStarted"
					? // its machine could not start it: there was never a terminal
						h.p
							.attrs({ role: "status", ...sx(styles.wait) })
							.children(
								`${
									life.why === "tool_missing"
										? `${harnessLabel(card.harness)} is not installed on ${machineName}, or the connector there cannot find it.`
										: life.why === "folder_missing"
											? `The folder this session was to start in is not there on ${machineName}.`
											: `${harnessLabel(card.harness)} could not start on ${machineName}.`
								} The Kira connector's output on that machine says more. Fix it there, then start a new session.`,
							)
					: card !== undefined && life?._tag === "Starting"
						? h.p
								.attrs({ role: "status", ...sx(styles.wait) })
								.children(
									up
										? `Starting ${harnessLabel(card.harness)} on ${machineName}…`
										: `${machineName} is offline. This session starts when it is back: run the Kira connector there.`,
								)
						: card !== undefined &&
							  (life?._tag === "Ended" || (model.line !== null && model.line.ended !== null)) &&
							  !model.live
							? // it ended before this page saw it: there is no screen to show, so say so
								h.p
									.attrs({ role: "status", ...sx(styles.wait) })
									.children(
										`This session ended. Its terminal closed with it on ${machineName}; Kira keeps nothing a terminal showed.`,
									)
							: card !== undefined &&
								TerminalView(h)
									.key(card.id)
									.attrs({
										"aria-label": `Terminal of ${card.title}`,
										...sx(styles.terminal),
									})
									.session(card.id)
									.on("line", (line) => TerminalPageMessage.LineChanged({ line })),
			),
		)
	},
})
