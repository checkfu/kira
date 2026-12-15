import { CARRIED_ON_WORDS, isCarryOn } from "@kira/board/CarryOn"
import { runCardOf } from "@kira/board/ConversationRuns"
import { browserUsed, CodeEvent, handoffOf, hostLacks } from "@kira/board/CodeFeed"
import type { HostLacks } from "@kira/board/CodeFeed"
import { keptAs } from "../Drafts.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { ShowSidebarButton } from "../ui/uicontext/components/AppShell.ts"
import { factLook } from "../HeaderFacts.ts"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Made } from "@kira/board/ChatMade"
import { chatLifeOf, chatLifeSeen, chatWord } from "@kira/board/HostedBots"
import { footerState, isWorking, turnsOf, withAnswers } from "../CodeRun.ts"
import { BotChatMadeOf } from "../kira/ChatMade.ts"
import { ApprovalsPastOf } from "../kira/Notices.ts"
import type { Turn } from "../CodeRun.ts"
import {
	BotChatGet,
	EditBotChat,
	GetMe,
	prefixShown,
	HostedBots,
	HostedBotsRetired,
	HostedBotsShared,
	readFailed,
	refusedAs,
	RetryBotChat,
	settledAs,
} from "../Kira.ts"
import { ApprovalCards } from "../ApprovalCards.ts"
import { BotAsks } from "./Asks.ts"
import { HandoffCards } from "./Handoffs.ts"
import { SecretAskCards } from "./SecretAsks.ts"
import { Given, WaitingMessages } from "../WaitingMessages.ts"
import { withLinks } from "../KeyLinks.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { record } from "../RecordPage.ts"
import { AppRoute, botsYoursHref, hostedBotHref } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { ConversationViewport } from "../ui/uicontext/components/ConversationViewport.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Prose } from "../ui/uicontext/components/Prose.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botDoing, doingWords, stepOf } from "./Doing.ts"
import type { BotDoing } from "./Doing.ts"
import { BotFace } from "./Face.ts"
import type { Faced } from "./Face.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ToolCallGroup } from "../ui/uicontext/components/ToolCallGroup.ts"
import { TurnFooter } from "../ui/uicontext/components/TurnFooter.ts"
import { color, corner, density, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { NOT_SENT, Send, sendEnded, sendOutcome } from "./Send.ts"
import { spoken } from "./CallWords.ts"
import { askedOf, doorAnswers, madeBy, MadeCards } from "./Made.ts"
import { BotChatFiles, botFileHref, ChatFeed, SendToBot, sizeWord } from "./Chat.ts"
import { conversationText, ExportConversation, exportName } from "./Export.ts"
import { LibraryPanel } from "./Library.ts"
import { handOf, HandoffCard, LiveFrame } from "../BrowserPane.ts"
import { FilesButton, FilesPanel } from "../CodeFiles.ts"
import { shellOf, ShellPanel } from "../CodeShell.ts"
import { onNarrow } from "../Narrow.ts"
import { CloseButton } from "../CloseButton.ts"

// A chat with one of a person's bots: what they said, and what the bot said and did in Kira,
// live, with a composer under it. Its run is on the agents' host, started by the server.

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

/** A turn, for what a command's row brings into view. */
const TurnAt = Html.ref("BotChat.turn", "article")

/** What is open beside the conversation: one at a time. */
const Beside = Schema.Literals(["none", "files", "library", "commands"])

const styles = stylex.create({
	unread: { flex: 1, display: "grid", placeItems: "center", padding: space.xl },
	chat: {
		display: "grid",
		// header, what is said under it, the browser when shown, the transcript, the composer: each in
		// its own row, so the transcript has the room whichever of them are there
		gridTemplateRows: "auto auto auto minmax(0, 1fr) auto",
		gridTemplateColumns: "minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	// with a panel open, the conversation and the panel share the width
	embedded: { height: 440 },
	withPanel: {
		gridTemplateColumns: {
			default: "minmax(0, 1fr) minmax(320px, 44%)",
			[NARROW_SHELL]: "minmax(0, 1fr)",
		},
	},
	// beside the conversation and its composer; on a phone, over both
	panel: {
		gridColumn: { default: "2", [NARROW_SHELL]: "1" },
		gridRow: "4 / span 2",
		zIndex: 1,
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minWidth: 0,
		minHeight: 0,
		overflow: "auto",
		padding: space.lg,
		backgroundColor: color.panel,
		borderInlineStartWidth: { default: 1, [NARROW_SHELL]: 0 },
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	panelHead: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	panelTitle: { margin: 0, fontSize: font.base, fontWeight: 600 },
	// what can be read beside the conversation, under the header: a row of its own, so a phone has it
	beside: {
		gridColumn: "1 / -1",
		gridRow: "2",
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.xs,
		paddingInline: space.lg,
		paddingBlock: space.xs,
	},
	besideButtons: { display: "flex", gap: space.xs },
	// the browser and the bot's request to take it over, as one row over the conversation
	browser: {
		gridColumn: "1 / -1",
		gridRow: "3",
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		padding: space.md,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		backgroundColor: color.panel,
	},
	header: {
		gridColumn: "1 / -1",
		gridRow: "1",
		display: "flex",
		alignItems: "center",
		columnGap: space.md,
		// on a phone its buttons go on to a second row, so each can be reached
		flexWrap: { default: "nowrap", [NARROW_SHELL]: "wrap" },
		minHeight: density.header,
		paddingBlock: { default: 0, [NARROW_SHELL]: space.xs },
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	back: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		fontSize: font.sm,
		color: color.muted,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	// typed straight into the header, as a record's title is into its page
	title: {
		flexGrow: 1,
		minWidth: 0,
		fontSize: font.sm,
		fontWeight: 500,
		textOverflow: "ellipsis",
		overflow: "hidden",
		whiteSpace: "nowrap",
	},
	viewport: {
		gridColumn: "1",
		gridRow: "4",
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
	transcript: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxl,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
	turn: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	// the bot's face over its answer, at the answer's own start
	answerer: { display: "flex", alignItems: "center", marginBlockEnd: `calc(-1 * ${space.sm})` },
	// Kira carrying a turn on at the service's cap: a quiet line, never a person's bubble
	carriedOn: {
		alignSelf: "flex-start",
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	/** a task's or a watch's run, which Kira sent: not the person's words */
	runCard: {
		alignSelf: "flex-start",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.sm,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	runWords: { margin: 0, marginBlockStart: space.xs, whiteSpace: "pre-wrap", color: color.fg },
	prompt: {
		alignSelf: "flex-end",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.md,
		borderRadius: corner.card,
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.base,
		lineHeight: 1.5,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	// a group of calls, and under it the cards of what they made
	calls: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	text: { fontSize: font.base, lineHeight: 1.6, color: color.fg, minWidth: 0 },
	dock: {
		gridColumn: "1",
		gridRow: "5",
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: space.lg,
		boxSizing: "border-box",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	files: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		padding: 0,
		listStyle: "none",
	},
	file: {
		display: "inline-flex",
		alignItems: "baseline",
		gap: space.sm,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.control,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		color: color.fg,
		fontSize: font.sm,
		textDecoration: "none",
	},
	fileName: { fontWeight: 500 },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
	starting: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	spinner: {
		inlineSize: "0.9em",
		blockSize: "0.9em",
		borderRadius: "50%",
		borderWidth: 1.5,
		borderStyle: "solid",
		borderColor: color.line,
		borderTopColor: color.muted,
		animationName: spin,
		animationDuration: "800ms",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
})

/** How many of its person's messages a chat's feed has told of. */
const heardOf = (events: ReadonlyArray<CodeEvent>) =>
	events.filter((event) => event.type === "user.message").length

/**
 * Whether the bot is at work, as the page shows it: its feed's last turn goes on; or the board
 * has it at work (`working`) and the feed has yet to tell of the message that set it to work: the
 * chat's first, or the one this page sent last (`sentAfter`, how many the feed had told of then).
 * Its answer is read from the feed, so the chat rests only once the feed has that turn whole.
 */
const atWork = (turns: ReadonlyArray<Turn>, working: boolean, sentAfter: number | null): boolean =>
	isWorking(turns) ||
	(working && (turns.length === 0 || (sentAfter !== null && turns.length <= sentAfter)))

/** What the page says, once, while its chat's feed is broken and asked for less often. */
export const CHAT_FEED_BROKEN =
	"Can't hear this chat right now. Kira keeps trying, less often the longer it takes."

const ChatMessage = UiSchema.TaggedEnum({
	GotEvent: { event: CodeEvent },
	GotPreview: { id: Schema.String, text: Schema.String },
	LostFeed: { reason: Schema.String },
	/** its feed, which had broken, is back */
	MendedFeed: {},
	SentMessage: {
		text: Schema.String,
		files: Schema.Array(Schema.String),
		request: Schema.String,
		/** Stop and send: the run is stopped first */
		interrupts: Schema.Boolean,
		/** while the bot works: steering its turn, or waiting for it to end */
		how: Schema.optional(Schema.Literals(["steer", "queue"])),
	},
	Attached: {
		ids: Schema.Array(Schema.String),
		added: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
	},
	RequestedStop: {},
	/** the bot is told its person's answer to what it held: not the composer's message */
	ToldAnswer: { text: Schema.String },
	/** a waiting message was taken back: its words go back in the box */
	TookBack: { given: Given },
	Sent: { error: Schema.NullOr(Schema.String) },
	/** a message's send ended, by the composer's name for it: it went, or not, with why */
	SentTo: { request: Schema.String, error: Schema.NullOr(Schema.String) },
	ClickedRetry: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	ClickedWatch: {},
	ClickedHideBrowser: {},
	/** its person took the browser over, answering the bot's request for it */
	TookBrowser: { ask: Schema.String },
	/** they gave it back, or said they could not: the bot has its answer */
	GaveBrowserBack: {},
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	ClickedArchive: {},
	CanceledArchive: {},
	ConfirmedArchive: {},
	/** the chat was put away, or was not and why */
	Archived: { error: Schema.NullOr(Schema.String) },
	ClickedRestore: {},
	/** Files or Commands pressed: it opens beside the conversation, or closes when it was open */
	ToggledBeside: { panel: Beside },
	/** Export pressed: the conversation as shown, as a file of this name */
	ClickedExport: { title: Schema.String, bot: Schema.String },
	/** a command's row asked for the turn it ran in */
	ShowedTurn: { turn: Schema.String },
	/** the window turned as narrow as the phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
})

/** Putting the chat away: not asked, asked whether to, or sent and waiting for its answer. */
const Archiving = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Asking", {}),
	Schema.TaggedStruct("Pending", {}),
])

/** What resetting a conversation does, asked before it is done. */
export const RESET_MEANS =
	"The next message you send starts a new conversation. It keeps its memory, its tasks and watches, and the files it saved as outputs. This conversation's working files stay readable under Earlier conversations."

/** What the agent service does with a conversation's computer, said on its page. */
export const CONVERSATION_NOTE =
	"Your conversation with it goes on from message to message, and the files it saves stay."

/** Said once its browser has opened: what becomes of it. */
export const BROWSER_NOTE = "Its browser closes after ten idle minutes and forgets its sign-ins."

/** What this agent service was set up without, once the bot's own calls were told so. */
export const lacksWords = ({ browser, pages }: HostLacks): string | null => {
	const what = [
		...(browser ? ["open a browser"] : []),
		...(pages ? ["read web pages or search the web"] : []),
	]
	return what.length === 0 ? null : `The agent service here can't ${what.join(", or ")}.`
}

/** What archiving a chat does, asked before it is done. */
const ARCHIVE_MEANS =
	"It leaves your lists. A link to it still opens it, and it can be restored there. What the bot did in Kira stays, and can still be put back from history."

/** What the header's button for the browser says. */
const browserButton = (watching: boolean): string =>
	watching ? "Hide the browser" : "Watch the browser"

const sent = Command.match({
	onSuccess: () => ChatMessage.Sent({ error: null }),
	onFailure: (error: string) => ChatMessage.Sent({ error }),
})

/** An event's time in milliseconds; null where there is none to read. */
const timeOf = (at: string | undefined): number | null => {
	const time = at === undefined ? Number.NaN : Date.parse(at)
	return Number.isNaN(time) ? null : time
}

/** One chat with a bot, by id. */
export const BotChatPage = Html.component({
	name: "BotChat",
	props: Schema.Struct({
		id: Schema.String,
		/** shown inside a group's page: its feed and cards alone, with no header and no box to write in */
		embedded: Schema.optional(Schema.Boolean),
	}),
	reads: { now: nowSource },
	model: Schema.Struct({
		events: Schema.Array(CodeEvent),
		preview: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
		lost: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
		/** the message being sent from the composer, which keeps it until this says it went */
		send: Send,
		latest: Schema.String,
		/**
		 * How many of its person's messages the feed had told of when this page last sent one, until
		 * that send failed: the board has the bot at work at once, and the feed tells of the message
		 * a little later.
		 */
		sentAfter: Schema.NullOr(Schema.Int),
		/** the words of the message last taken back, for the box to take in */
		given: Schema.NullOr(Given).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the pictures picked in the composer, by its ids for them, until the message goes */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
		/** its live view is shown above the conversation: asked for afresh each time it is shown */
		watching: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/**
		 * The ask of the bot's request to take its browser over that its person took, until they
		 * answered it: with what the feed says the bot asked, it is who has the browser.
		 */
		holding: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the title as typed in the header, until it is left: null while nobody types */
		title: Schema.NullOr(Schema.String),
		archiving: Archiving,
		beside: Beside.pipe(Schema.withDecodingDefaultKey(Effect.succeed("none" as const))),
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: ChatMessage,
	queries: {
		chat: { query: BotChatGet, args: ({ props }) => ({ id: props.id }) },
		// the workspace's key prefix: an issue a reply names by its key is a link to it
		me: { query: GetMe, args: () => ({}) },
		bots: { query: HostedBots, args: () => ({}) },
		// a teammate's chat is with a bot shared with them: its name and face are there
		shared: { query: HostedBotsShared, args: () => ({}) },
		// its bot is in neither: retired or deleted, its name and face are there, and how it stands
		retired: {
			query: HostedBotsRetired,
			args: ({ queries }) => {
				const bot = Option.getOrUndefined(AsyncResult.value(queries.chat))?.bot
				const own = Option.getOrUndefined(AsyncResult.value(queries.bots))
				const shared = Option.getOrUndefined(AsyncResult.value(queries.shared))
				return bot === undefined ||
					own === undefined ||
					shared === undefined ||
					[...own, ...shared].some((each) => each.id === bot)
					? undefined
					: {}
			},
		},
		// what became of what it held for a yes: a held call waits only while its approval does
		approvals: { query: ApprovalsPastOf, args: () => ({ take: 50 }) },
		// what its calls made or changed in Kira, as the door answered them: its cards
		made: {
			query: BotChatMadeOf,
			args: ({ props, model }) => {
				const asked = askedOf(doorAnswers(model.events))
				return asked === undefined ? undefined : { id: props.id, asked }
			},
		},
		// what the bot left for its person, read again after each turn that ended
		files: {
			query: BotChatFiles,
			args: ({ props, model, queries }) =>
				(Option.getOrUndefined(AsyncResult.value(queries.chat))?.run ?? null) === null
					? undefined
					: {
							id: props.id,
							turns: turnsOf(model.events, model.preview).filter((turn) => turn.endedAt !== null)
								.length,
						},
		},
	},
})
	.make({
		init: () => ({
			events: [],
			preview: null,
			lost: null,
			error: null,
			send: NOT_SENT,
			latest: "",
			sentAfter: null,
			given: null,
			held: [],
			watching: false,
			holding: null,
			title: null,
			archiving: { _tag: "Idle" },
			beside: "none",
			narrow: false,
		}),
		subscriptions: ($) => {
			const chat = Option.getOrUndefined(AsyncResult.value($.queries.chat))
			// a chat whose run hasn't started has nothing to follow: it is read again until it has
			// there is a feed to follow once the chat has its run
			const follow = chat === undefined || chat.run === null ? null : chat.id
			return [
				onNarrow((narrow) => ChatMessage.ChangedWidth({ narrow })),
				Subscription.make("bot-chat-feed", follow, (id) =>
					id === null
						? Stream.empty
						: Stream.unwrap(
								Effect.map(Effect.service(ChatFeed), (feed) =>
									feed
										.follow(id)
										.pipe(
											Stream.map((item) =>
												item._tag === "Event"
													? ChatMessage.GotEvent({ event: item.event })
													: item._tag === "Preview"
														? ChatMessage.GotPreview({ id: item.id, text: item.text })
														: item._tag === "Broken"
															? ChatMessage.LostFeed({ reason: CHAT_FEED_BROKEN })
															: ChatMessage.MendedFeed(),
											),
										),
								),
							),
				),
			]
		},
		update: ($, message) => {
			const chat = Option.getOrUndefined(AsyncResult.value($.queries.chat))
			return ChatMessage.match(message, {
				GotEvent: ({ event }) =>
					$.model.events.some((e) => e.seq === event.seq)
						? $.model
						: $.evolve({
								events: (events) => [...events, event],
								preview: (preview) => (preview?.id === event.id ? null : preview),
								lost: null,
							}),
				GotPreview: ({ id, text }) => $.evolve({ preview: { id, text } }),
				LostFeed: ({ reason }) => $.evolve({ lost: reason }),
				MendedFeed: () => $.evolve({ lost: null }),
				SentMessage: ({ text, files, request, interrupts, how }) => {
					const pictures = files.flatMap(
						(id) => $.model.held.find((held) => held.id === id)?.file ?? [],
					)
					// the files stay held, and the words in the box, until the send is answered
					return text.trim() === "" && pictures.length === 0
						? $.evolve({ send: sendEnded(request, null) })
						: $.evolve({
								error: null,
								send: { _tag: "Pending", request },
								latest: (sends) => String(Number(sends || "0") + 1),
								sentAfter: heardOf($.model.events),
							}).run(
								SendToBot.make({
									id: $.props.id,
									text,
									files: pictures,
									...(interrupts ? { interrupt: true } : {}),
									...(how === undefined || interrupts ? {} : { how }),
								}).pipe(
									Command.match({
										onSuccess: () => ChatMessage.SentTo({ request, error: null }),
										onFailure: (error: string) => ChatMessage.SentTo({ request, error }),
									}),
								),
							)
				},
				// it went: its files are let go of. It did not: the composer keeps it, and says why
				SentTo: ({ request, error }) =>
					$.evolve({
						send: sendEnded(request, error),
						held: error === null ? [] : $.model.held,
						sentAfter: error === null ? $.model.sentAfter : null,
					}),
				Attached: ({ ids, added }) =>
					$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
				// said for its person, beside whatever they are writing: the composer's own send is not touched
				TookBack: ({ given }) => $.evolve({ given }),
				ToldAnswer: ({ text }) =>
					$.evolve({
						error: null,
						latest: (sends) => String(Number(sends || "0") + 1),
						sentAfter: heardOf($.model.events),
					}).run(SendToBot.make({ id: $.props.id, text, files: [] }).pipe(sent)),
				RequestedStop: () =>
					$.evolve({ error: null }).run(SendToBot.make({ id: $.props.id, text: null }).pipe(sent)),
				Sent: ({ error }) => $.evolve({ error }),
				ClickedRetry: () =>
					$.evolve({ error: null }).run(
						RetryBotChat.make({ id: $.props.id }).pipe(
							settledAs((reason) => ChatMessage.Settled({ reason })),
						),
					),
				Settled: ({ reason }) => $.evolve({ error: reason }),
				ClickedWatch: () => $.evolve({ watching: true }),
				ClickedHideBrowser: () => $.evolve({ watching: false }),
				// taking it over shows it, and the person has it until they answer
				TookBrowser: ({ ask }) => $.evolve({ watching: true, holding: ask }),
				GaveBrowserBack: () => $.evolve({ holding: null }),
				TypedTitle: ({ title }) => $.evolve({ title }),
				ChangedTitle: ({ title }) => {
					const to = title.trim()
					return chat === undefined || to === "" || to === chat.title
						? $.evolve({ title: null })
						: $.evolve({ title: null, error: null }).run(
								EditBotChat.make({ id: $.props.id, field: "title", was: chat.title, to }).pipe(
									settledAs((reason) => ChatMessage.Settled({ reason })),
								),
							)
				},
				ClickedArchive: () =>
					$.model.archiving._tag === "Idle" ? $.evolve({ archiving: { _tag: "Asking" } }) : $.model,
				CanceledArchive: () =>
					$.model.archiving._tag === "Asking" ? $.evolve({ archiving: { _tag: "Idle" } }) : $.model,
				ConfirmedArchive: () =>
					$.model.archiving._tag === "Asking"
						? $.evolve({ archiving: { _tag: "Pending" }, error: null }).run(
								// a bot's one conversation is not put away: Reset clears its mark, and the next
								// message makes a new one
								(chat?.main === true
									? EditBotChat.make({ id: $.props.id, field: "main", was: true, to: false })
									: EditBotChat.make({ id: $.props.id, field: "archived", was: false, to: true })
								).pipe(settledAs((error) => ChatMessage.Archived({ error }))),
							)
						: $.model,
				// put away, it is out of the person's way: they land on its bot's page
				Archived: ({ error }) =>
					error !== null || chat === undefined
						? $.evolve({ archiving: { _tag: "Idle" }, error })
						: $.run(
								Router.push(AppRoute, AppRoute.HostedBot({ params: { id: chat.bot } })).pipe(
									Command.asNoop,
								),
							),
				ClickedRestore: () =>
					$.evolve({ error: null }).run(
						EditBotChat.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(
							settledAs((reason) => ChatMessage.Settled({ reason })),
						),
					),
				ToggledBeside: ({ panel }) =>
					$.evolve({ beside: (open) => (open === panel ? "none" : panel) }),
				ClickedExport: ({ title, bot }) =>
					$.run(
						ExportConversation.make({
							name: exportName(title),
							text: conversationText(title, bot, turnsOf($.model.events, null)),
						}).pipe(Command.asNoop),
					),
				// on a phone the panel lies over the conversation: it closes to show the turn
				ShowedTurn: ({ turn }) =>
					$.evolve({ beside: $.model.narrow ? "none" : $.model.beside }).run(
						HtmlCommand.scrollIntoView(TurnAt.at(turn), () => Component.noop, { block: "start" }),
					),
				ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			})
		},
		head: ($) => {
			const chat = Option.getOrUndefined(AsyncResult.value($.queries.chat))
			return [Head.title(chat?.title.trim() || "Chat")]
		},
		view: (h, model) => {
			const chat = Option.getOrUndefined(AsyncResult.value(h.queries.chat))
			if (chat === undefined) {
				return h.div.attrs(sx(styles.unread)).children(
					readFailed(h.queries.chat)
						? refusedAs(h.queries.chat, "NotFound")
							? EmptyState(h, {
									title: "There's no such chat",
									hint: "Its address may be wrong, or it's someone else's.",
									actions: ButtonLink(h, botsYoursHref(), { size: "sm" }).children("Your bots"),
								})
							: NotLoaded(h, { key: "not-loaded", props: { what: "this chat", page: true } })
						: h.p.attrs(sx(styles.note)).children("Loading…"),
				)
			}
			const bot = [
				...Option.getOrElse(AsyncResult.value(h.queries.bots), () => []),
				...Option.getOrElse(AsyncResult.value(h.queries.shared), () => []),
			].find((each) => each.id === chat.bot)
			// retired or deleted, the conversation is read and not changed: no box to write in, nothing to
			// answer, reset or put away
			const ended =
				bot === undefined
					? Option.getOrElse(AsyncResult.value(h.queries.retired), () => []).find(
							(each) => each.id === chat.bot,
						)
					: undefined
			const faced: Faced | undefined = bot ?? ended
			// each said only where it is so: a browser's end once one has opened, and what the agent
			// service has none of once the bot was told
			const notes =
				ended === undefined
					? [
							chat.main === true ? CONVERSATION_NOTE : null,
							chat.main === true && browserUsed(model.events) ? BROWSER_NOTE : null,
							lacksWords(hostLacks(model.events)),
						].filter((note) => note !== null)
					: []
			const name = bot?.name ?? ended?.name ?? "Your bot"
			const turns = withAnswers(
				turnsOf(model.events, model.preview),
				model.events,
				Option.getOrElse(AsyncResult.value(h.queries.approvals), () => []),
			)
			// once the bot has opened its browser, its person can watch it, and take over
			const browsed = browserUsed(model.events)
			// who has it: the bot, or its person asked to take over, or taken over
			const hand = handOf(handoffOf(model.events), model.holding)
			// each call by the tool it called: its words are said from that name
			const tools = new Map(model.events.map((event) => [event.id, event.tool]))
			// the cards under a group of calls: what those calls made
			const answers = doorAnswers(model.events)
			const inKira = Option.getOrElse(AsyncResult.value(h.queries.made), () => [])
			const madeOf = (calls: ReadonlyArray<{ readonly id: string }>) =>
				madeBy(inKira, answers, calls)
			// one state at a time: what the board holds, with the feed's word on whether it is at work
			const life = chatLifeSeen(
				chatLifeOf(chat),
				atWork(turns, chatLifeOf(chat)._tag === "Working", model.sentAfter),
			)
			const starting = life._tag === "Starting"
			const working = life._tag === "Working" || starting
			const latest = turns.at(-1)
			const step = stepOf(latest, tools)
			const now = nowOf(h)
			// its face and the fact beside it say one thing: the step it is on, as its feed tells it
			const doing: BotDoing = working
				? {
						_tag: "Working",
						step,
						since: timeOf(step === null ? latest?.startedAt : latest?.lastAt),
					}
				: bot === undefined
					? { _tag: "Resting" }
					: botDoing(bot, [chat])
			const state = step === null ? chatWord(life) : (doingWords(doing, now) ?? chatWord(life))
			const made = Option.getOrElse(AsyncResult.value(h.queries.files), () => [])
			return h.div
				.attrs(
					sx(
						styles.chat,
						h.props.embedded === true && styles.embedded,
						model.beside !== "none" && styles.withPanel,
					),
				)
				.children(
					// the hidden sidebar comes back from the row's start, as a page's bar has it
					h.props.embedded !== true &&
						h.header.attrs(sx(styles.header)).children(
							ShowSidebarButton(h),
							h.a
								.attrs({ href: hostedBotHref(chat.bot), ...sx(styles.back) })
								.children(
									faced !== undefined && BotFace(h, { bot: faced, size: "sm", doing, now }),
									name,
								),
							// the conversation is the bot's one with this person: it has no title of its own
							chat.main === true
								? h.span.attrs(sx(styles.title)).children("Your conversation")
								: h.input
										.attrs({
											type: "text",
											"aria-label": "Title",
											// put away, it is read as it was: restored, it is renamed again
											readonly: chat.archived === true || ended !== undefined ? "" : undefined,
											...sx(record.field, styles.title),
										})
										.value(model.title ?? chat.title)
										.on("input", ({ value }) => ChatMessage.TypedTitle({ title: value }))
										.on("change", ({ value }) => ChatMessage.ChangedTitle({ title: value })),
							// how it stands, as a Code session's header says its facts
							h.span
								.attrs(sx(...factLook()))
								.children(
									FrameIcon(
										h,
										chat.archived === true || ended !== undefined ? "archive" : "pulse",
										12,
									),
									ended !== undefined
										? ended.stay === "retired"
											? "Retired"
											: "Deleted"
										: chat.archived === true
											? "Archived"
											: state,
								),
							ended === undefined &&
								(browsed || model.watching) &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": model.watching ? "true" : "false" })
									.on(
										"click",
										model.watching ? ChatMessage.ClickedHideBrowser() : ChatMessage.ClickedWatch(),
									)
									.children(browserButton(model.watching)),
							chat.main === true &&
								ButtonLink(h, hostedBotHref(chat.bot), { size: "sm", emphasis: "ghost" }).children(
									"Earlier conversations",
								),
							chat.main === true &&
								ended === undefined &&
								ButtonLink(h, hostedBotHref(chat.bot), { size: "sm", emphasis: "ghost" }).children(
									"Settings",
								),
							ended !== undefined
								? null
								: chat.archived === true
									? Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", ChatMessage.ClickedRestore())
											.children("Restore")
									: Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", ChatMessage.ClickedArchive())
											.children(chat.main === true ? "Reset conversation" : "Archive"),
						),
					h.props.embedded !== true &&
						h.div.attrs(sx(styles.beside)).children(
							notes.length > 0 && h.p.attrs(sx(styles.note)).children(notes.join(" ")),
							h.div.attrs(sx(styles.besideButtons)).children(
								FilesButton(h, {
									key: "files-button",
									props: { open: model.beside === "files" },
									onEmit: () => ChatMessage.ToggledBeside({ panel: "files" }),
								}),
								besideButton(h, "library", model.beside),
								besideButton(h, "commands", model.beside),
								// not while its feed is broken: the file would miss what came since, and not say so
								turns.length > 0 &&
									model.lost === null &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ title: "Save this conversation as a markdown file" })
										.on(
											"click",
											ChatMessage.ClickedExport({
												title: chat.main === true ? `Conversation with ${name}` : chat.title,
												bot: name,
											}),
										)
										.children("Export"),
							),
						),
					ended === undefined &&
						(model.watching || hand._tag !== "Agent") &&
						h.div.attrs(sx(styles.browser)).children(
							hand._tag !== "Agent" &&
								HandoffCard(h, {
									key: `handoff:${h.props.id}`,
									props: { kind: "bot", id: h.props.id, who: name, hand },
									onEmit: (event) =>
										event._tag === "Took"
											? ChatMessage.TookBrowser({ ask: event.ask })
											: ChatMessage.GaveBrowserBack(),
								}),
							model.watching &&
								LiveFrame(h, {
									key: `live:${h.props.id}`,
									props: { kind: "bot", id: h.props.id, title: `The browser ${name} drives` },
								}),
						),
					h.div.attrs(sx(styles.viewport)).children(
						ConversationViewport(h, {
							key: h.props.id,
							props: {
								label: `Chat with ${name}`,
								...(model.latest === "" ? {} : { latest: model.latest }),
							},
							slots: {
								content: h.div.attrs(sx(styles.transcript)).children(
									life._tag === "NotStarted" &&
										ended === undefined &&
										InlineNotice(h, {
											tone: "danger",
											text: life.why,
											action: Button(h, { size: "sm" })
												.on("click", ChatMessage.ClickedRetry())
												.children("Try again"),
										}),
									// it never began, and now it won't
									turns.length === 0 &&
										ended !== undefined &&
										chat.run === null &&
										h.p.attrs(sx(styles.note)).children("Nothing was said here."),
									turns.length === 0 &&
										life._tag !== "NotStarted" &&
										model.lost === null &&
										(ended === undefined || chat.run !== null) &&
										h.p
											.attrs({ role: "status", ...sx(styles.starting) })
											.children(
												h.span.attrs(sx(styles.spinner)),
												starting
													? bot?.state === "making"
														? `${name} is being made…`
														: `Starting ${name}…`
													: "Reading the chat…",
											),
									turns.map((turn, index) =>
										turnView(
											h,
											chat.id,
											turn,
											index === turns.length - 1,
											prefixShown(h.queries.me),
											tools,
											faced,
											madeOf,
										),
									),
									model.lost !== null && h.p.attrs(sx(styles.error)).children(model.lost),
								),
							},
						}),
					),
					h.div.attrs(sx(styles.dock)).children(
						// what it made is never shown as nothing when it only can't be read
						readFailed(h.queries.files) &&
							h.p
								.attrs({ role: "status", ...sx(styles.note) })
								.children(`Couldn't read the files ${name} made just now.`),
						made.length > 0 &&
							h.ul.attrs({ "aria-label": `Files ${name} made`, ...sx(styles.files) }).children(
								made.map((file) =>
									h.li.key(file.id).children(
										h.a
											.attrs({
												href: botFileHref(chat.id, file.id),
												download: file.name,
												"aria-label": `Download ${file.name}, ${sizeWord(file.size)}`,
												...sx(styles.file),
											})
											.children(
												h.span.attrs(sx(styles.fileName)).children(file.name),
												h.span.attrs(sx(styles.note)).children(sizeWord(file.size)),
											),
									),
								),
							),
						// what it handed to other bots of its person's, each with its face and a link to its run
						HandoffCards(h, { key: `handoffs:${chat.id}`, props: { id: chat.id } }),
						// what the host holds its run for a yes on: read while the turn rests on one
						ended === undefined &&
							turns.at(-1)?.state === "asked" &&
							BotAsks(h, { key: `host-asks:${chat.id}`, props: { id: chat.id, bot: chat.bot } }),
						// what it holds for its person's yes, answered here, where it asked
						ended === undefined &&
							ApprovalCards(h, {
								key: `asks:${chat.id}`,
								props: { whenNone: null, chat: { id: chat.id, bot: chat.bot } },
								// the bot hears its person's answer in the chat, as if they had said it
								onEmit: only({
									Answered: ({ tell }) => ChatMessage.ToldAnswer({ text: tell }),
								}),
							}),
						// what the bot asked its person for, a secret: said where it would go; the bot hears the answer
						ended === undefined &&
							SecretAskCards(h, {
								key: `secrets:${chat.id}`,
								props: { bot: chat.bot, name },
								onEmit: only({
									Answered: ({ tell }) => ChatMessage.ToldAnswer({ text: tell }),
								}),
							}),
						model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
						// what was written for the bot while it worked and is not read yet: kept by Kira, each
						// with a way to take it back, and sent when the bot rests
						h.props.embedded !== true &&
							ended === undefined &&
							WaitingMessages(h, {
								key: `waiting:${chat.id}`,
								props: { id: chat.id, tick: model.latest, ended: false, kind: "bot" },
								onEmit: ({ given }) => ChatMessage.TookBack({ given }),
							}),
						h.props.embedded !== true &&
							ended !== undefined &&
							InlineNotice(h, {
								tone: "info",
								text: `${name} ${ended.stay === "retired" ? "is retired" : "was deleted"}. You can read this conversation and export it.`,
								action: ButtonLink(h, hostedBotHref(ended.id), {
									size: "sm",
									emphasis: "ghost",
								}).children(`About ${name}`),
							}),
						h.props.embedded !== true &&
							ended === undefined &&
							Composer(h, {
								key: h.props.id,
								props: {
									label: `Message ${name}`,
									agentId: `bot-chat-composer:${h.props.id}`,
									given: model.given,
									...keptAs(h.queries.me, `bot-chat:${h.props.id}`),
									placeholder: starting
										? `${name} is starting…`
										: working
											? `Tell ${name} something now…`
											: `Reply to ${name}…`,
									busy: working,
									running: working && !starting,
									// words written while it works can stop it and go, not only queue behind it
									stopAndSend: true,
									// while it works: Enter steers its turn, mod+Enter waits for it to end
									whileRunning: "steer",
									stopLabel: "Stop now",
									disabledReason:
										life._tag === "Starting" || life._tag === "NotStarted"
											? `Wait for ${name} to start.`
											: bot?.paused === true
												? `${name} is paused.`
												: null,
									hints: false,
									// the caret is in the box as the page opens, or as soon as the box takes words: a
									// chat just begun opens while its bot starts, the box held, and what a person
									// typed next went nowhere (SEEN after a first message from a bot's page). Only
									// where the pointer is fine: on a touch screen the keyboard would cover the chat
									autoFocus:
										life._tag === "Starting" || life._tag === "NotStarted" || bot?.paused === true
											? false
											: "fine",
									// pictures picked, pasted or dropped anywhere on the page go with the next message
									attachments: true,
									// a mic, where the browser can hear: what is said is written into the box
									dictation: true,
									// what was written stays until the send is answered: a send that failed can be sent again
									outcome: sendOutcome(model.send),
								},
								onEmit: (event) =>
									event._tag === "Sent"
										? ChatMessage.SentMessage({
												text: event.text,
												files: (event.files ?? []).map((file) => file.id),
												// the composer names every send
												request: event.request ?? "",
												interrupts: event.interrupts === true,
												...(event.how === undefined ? {} : { how: event.how }),
											})
										: event._tag === "Attached"
											? ChatMessage.Attached({
													ids: (event.files ?? []).map((file) => file.id),
													added: event.added ?? [],
												})
											: event._tag === "RequestedStop"
												? ChatMessage.RequestedStop()
												: undefined,
							}),
					),
					model.beside !== "none" &&
						h.aside.attrs({ "aria-label": BESIDE[model.beside], ...sx(styles.panel) }).children(
							h.div.attrs(sx(styles.panelHead)).children(
								h.h2.attrs(sx(styles.panelTitle)).children(BESIDE[model.beside]),
								CloseButton(h, {
									label: `Close ${BESIDE[model.beside].toLowerCase()}`,
									press: ChatMessage.ToggledBeside({ panel: model.beside }),
								}),
							),
							model.beside === "files"
								? FilesPanel(h, {
										key: `files:${chat.id}`,
										props: { kind: "bot", session: chat.id },
									})
								: model.beside === "library"
									? LibraryPanel(h, {
											key: `library:${chat.id}`,
											props: {
												chat: chat.id,
												turns: turns.filter((turn) => turn.endedAt !== null).length,
											},
										})
									: // until its feed has told of anything, what it ran is not known: not "none ran"
										chat.run !== null && model.events.length === 0 && model.lost === null
										? h.p
												.attrs({ role: "status", ...sx(styles.note) })
												.children("Reading what it ran…")
										: ShellPanel(h, {
												key: `commands:${chat.id}`,
												props: { entries: shellOf(turns), bot: true, unread: model.lost !== null },
												onEmit: ({ turn }) => ChatMessage.ShowedTurn({ turn }),
											}),
						),
					// mounted only while asked, so a page at rest holds no dialog
					model.archiving._tag !== "Idle" &&
						ConfirmDialog(h, {
							key: "archive-chat",
							open: true,
							title: chat?.main === true ? "Start this conversation afresh?" : "Archive this chat?",
							description: chat?.main === true ? RESET_MEANS : ARCHIVE_MEANS,
							confirmLabel: chat?.main === true ? "Reset" : "Archive",
							confirmDisabled: model.archiving._tag === "Pending",
							onCancel: ChatMessage.CanceledArchive(),
							onConfirm: ChatMessage.ConfirmedArchive(),
						}),
				)
		},
	})
	.pipe(Component.provide(ChatFeed.layer))

/** What can be read beside the conversation, by name. */
const BESIDE = { files: "Files", library: "Library", commands: "Commands" } as const

/** Opens one of them, or closes it when it is open. */
const besideButton = (
	h: Html.H<typeof ChatMessage.Type>,
	panel: keyof typeof BESIDE,
	open: typeof Beside.Type,
) =>
	Button(h, { size: "sm", emphasis: "ghost" })
		.attrs({ "aria-pressed": open === panel ? "true" : "false" })
		.on("click", ChatMessage.ToggledBeside({ panel }))
		.children(BESIDE[panel])

/**
 * What a bot wrote, as Markdown, with each issue key and web address in its words a link: the
 * same links a thread's messages have.
 */
const written = <M>(h: Html.H<M>, body: string, prefix: string) => {
	const linked = (text: string) => h.span.children(...withLinks(h, text, prefix))
	return Prose(h, body, { views: { Text: (_h, node) => linked(node.value) } })
}

/** The cards of what a group of calls made, or nothing where they made nothing. */
const madeCards = <M>(h: Html.H<M>, key: string, made: ReadonlyArray<Made>) =>
	made.length === 0 ? null : MadeCards(h, { key, props: { made } })

/**
 * `tools`: the name of the tool each call called, by the call's id, as its event says it.
 * `madeOf`: what a group of calls made or changed in Kira.
 */
const turnView = <M>(
	h: Html.H<M>,
	chat: string,
	turn: Turn,
	last: boolean,
	prefix: string,
	tools: ReadonlyMap<string, string | null>,
	bot: Faced | undefined,
	madeOf: (calls: ReadonlyArray<{ readonly id: string }>) => ReadonlyArray<Made>,
) => {
	const answer = [...turn.items].reverse().find((item) => item._tag === "Text")
	const elapsed = Date.parse(turn.endedAt ?? turn.lastAt) - Date.parse(turn.startedAt)
	const run = runCardOf(turn.prompt)
	return h.article
		.key(turn.id)
		.ref(TurnAt.at(turn.id))
		.attrs({ "aria-label": `Turn: ${turn.prompt.split("\n")[0] ?? ""}`, ...sx(styles.turn) })
		.children(
			isCarryOn(turn.prompt)
				? h.div.attrs(sx(styles.carriedOn)).children(CARRIED_ON_WORDS)
				: run !== undefined
					? h.div
							.attrs({
								"aria-label": `${run.what}: ${run.title}, ${run.at}`,
								...sx(styles.runCard),
							})
							.children(
								h.span.children(`${run.what}: ${run.title}, ${run.at}`),
								run.rest !== "" &&
									h.details.children(
										h.summary.children("What it was asked"),
										h.p.attrs(sx(styles.runWords)).children(run.rest),
									),
							)
					: h.div.attrs(sx(styles.prompt)).children(turn.prompt),
			// who answers, above its answer: thinking until it does anything, working while it does
			bot !== undefined &&
				h.div.attrs(sx(styles.answerer)).children(
					BotFace(h, {
						bot,
						size: "sm",
						state:
							turn.state !== "running" ? "idle" : turn.items.length === 0 ? "thinking" : "working",
					}),
				),
			turn.items.map((item) =>
				item._tag === "Text"
					? h.div
							.key(item.id)
							.attrs(sx(styles.text))
							.children(written(h, item.body, prefix))
					: h.div
							.key(item.id)
							.attrs(sx(styles.calls))
							.children(
								ToolCallGroup(h, {
									key: `${turn.id}:${item.id}`,
									props: {
										id: `${chat}:${turn.id}:${item.id}`,
										calls: item.calls.map((call) => spoken(call, tools.get(call.id) ?? null)),
										agentId: `bot-calls:${chat}:${turn.id}:${item.id}`,
									},
								}),
								madeCards(h, `made:${turn.id}:${item.id}`, madeOf(item.calls)),
							),
			),
			(turn.state !== "running" || last) &&
				TurnFooter(h, {
					key: `${chat}:${turn.id}`,
					elapsed: Math.max(0, Number.isNaN(elapsed) ? 0 : elapsed),
					at: turn.endedAt ?? undefined,
					// a bot's chat has nobody to give a yes: its turns are never `asked`, and read as stopped
					state: footerState(turn.state),
					...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
					copy: answer?._tag === "Text" ? answer.body : undefined,
				}),
		)
}
