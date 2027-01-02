import { lookingOf, lookingSource, lookingWords } from "../Looking.ts"
import { HeldFiles, filesFor, missingPicture, namesOf, withoutSent } from "../MessageFiles.ts"
import { Finding, findIn } from "./Find.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { browserUsed, handoffOf, hostLacks } from "@kira/board/CodeFeed"
import type { CodeEvent, HostLacks } from "@kira/board/CodeFeed"
import { keptDrawn } from "../Drawn.ts"
import { keptAs } from "../Drafts.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { ShowSidebarButton } from "../ui/uicontext/components/AppShell.ts"
import { factLook } from "../HeaderFacts.ts"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { chatLifeOf, chatLifeSeen, chatWord } from "@kira/board/HostedBots"
import type { ChatChange, ChatLife } from "@kira/board/HostedBots"
import { heardIn, isWorking, turnsOf, withAnswers } from "../CodeRun.ts"
import { BotChatMadeOf } from "../kira/ChatMade.ts"
import { ApprovalsPastOf } from "../kira/Notices.ts"
import type { Turn } from "../CodeRun.ts"
import {
	BotChatCosts,
	BotReplyPins,
	PinBotReply,
	BotChatGet,
	BotSpend,
	EditBotChat,
	GetMe,
	keyPrefixes,
	HostedBots,
	HostedBotsRetired,
	HostedBotsShared,
	Machines,
	SkillsOf,
	readFailed,
	refusedAs,
	failureText,
	RetryBotChat,
	StartBotChat,
	RetryHostedBot,
	settledAs,
} from "../Kira.ts"
import { Given, WaitingMessages } from "../WaitingMessages.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { record } from "../RecordPage.ts"
import { ConversationOpened } from "./ConversationOpened.ts"
import {
	AppRoute,
	botEarlierHref,
	botSettingsHref,
	botsYoursHref,
	hostedBotHref,
} from "../routes.ts"
import { limitWords } from "../SpendWords.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { FollowLink } from "../ui/uicontext/components/app/FollowLink.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import {
	COPY_WORDS,
	showToast,
	ToastProvider,
	UNTIL_CLOSED,
} from "../ui/uicontext/components/Toast.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { keptDraftLayer, MoveDraft, ReadDraft } from "../ui/uicontext/components/KeptDraft.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { ConversationViewport } from "../ui/uicontext/components/ConversationViewport.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botDoing, doingWords, stepOf } from "./Doing.ts"
import type { BotDoing } from "./Doing.ts"
import { BotFace } from "./Face.ts"
import type { Faced } from "./Face.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { NOT_SENT, Send, refusalIsOver, sendEnded, sendOutcome } from "./Send.ts"
import { askedOf, doorAnswers, madeBy } from "./Made.ts"
import { BotChatFiles, ChatFeedOf, SendToBot } from "./Chat.ts"
import { MakeGroup } from "./GroupCalls.ts"
import { Call, callTurn, canCall } from "./Call.ts"
import { chatCards } from "./ChatCards.ts"
import { skillCommands } from "./SkillCommands.ts"
import { ShowThinking, ThinkingShown } from "./Thinking.ts"
import { earlierWords } from "../KiraSaid.ts"
import { PromptRail, railOf } from "../PromptRail.ts"
import { quoted, QuoteSelection } from "../QuoteSelection.ts"
import { saidView, shownTurns, TurnAt, turnLook, turnView } from "./TurnView.ts"
import { conversationText, ExportConversation, exportName } from "./Export.ts"
import { chatMenu } from "./ChatMenu.ts"
import { ASIDE_COMMAND, ASIDE_NOTE, asideIn, AsidePanel } from "./Aside.ts"
import { LibraryOf, LibraryPanel } from "./Library.ts"
import { handOf, HandoffCard, LiveFrame } from "../BrowserPane.ts"
import { FilesButton, FilesPanel } from "../CodeFiles.ts"
import { shellOf, ShellPanel } from "../CodeShell.ts"
import { onNarrow, onTight } from "../Narrow.ts"
import { CloseButton } from "../CloseButton.ts"
import { stillOpen } from "../StillOpen.ts"

// A chat with one of a person's bots: what they said, and what the bot said and did in kira,
// live, with a composer under it. Its run is on the agents' host, started by the server.

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

/** What is open beside the conversation: one at a time. */
const Beside = Schema.Literals(["none", "files", "library", "commands", "aside"])

const styles = stylex.create({
	unread: { flex: 1, display: "grid", placeItems: "center", padding: space.xl },
	chat: {
		display: "grid",
		// header, what is said under it, the browser when shown, the transcript, the composer: each in
		// its own row, so the transcript has the room whichever of them are there
		gridTemplateRows: "auto auto auto auto minmax(0, 1fr) auto",
		gridTemplateColumns: "minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	// with a panel open, the conversation and the panel share the width
	withPanel: {
		gridTemplateColumns: {
			default: "minmax(0, 1fr) minmax(320px, 44%)",
			[NARROW_SHELL]: "minmax(0, 1fr)",
		},
	},
	// beside the conversation and its composer; on a phone, over both
	panel: {
		gridColumn: { default: "2", [NARROW_SHELL]: "1" },
		gridRow: "5 / span 2",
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
	// what is said under the header, a line each: two in one row of the grid lay over each other
	above: {
		gridColumn: "1 / -1",
		gridRow: "2",
		display: "flex",
		flexDirection: "column",
		minWidth: 0,
	},
	// what can be read beside the conversation, under the header: a row of its own, so a phone has it
	beside: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.xs,
		paddingInline: space.lg,
		paddingBlock: space.xs,
	},
	// the buttons for what can be read beside it, and its menu, at the row's end
	find: {
		gridColumn: "1 / -1",
		gridRow: "3",
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		flexWrap: "wrap",
		padding: space.sm,
	},
	findInput: { flex: "1 1 150px", minWidth: 0 },
	tools: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		marginInlineStart: "auto",
	},
	// the browser and the bot's request to take it over, as one row over the conversation
	browser: {
		gridColumn: "1 / -1",
		gridRow: "4",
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
		// one row, on a phone too: what does not fit is in its menu
		flexWrap: "nowrap",
		minHeight: density.header,
		paddingInline: { default: space.xl, [NARROW_SHELL]: space.md },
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
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		fontSize: font.sm,
		color: color.muted,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	// typed straight into the header, as a record's title is into its page
	title: {
		flexGrow: 1,
		minWidth: 0,
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		fontSize: font.sm,
		fontWeight: 500,
		textOverflow: "ellipsis",
		overflow: "hidden",
		whiteSpace: "nowrap",
	},
	viewport: {
		gridColumn: "1",
		gridRow: "5",
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
		// Quote lies over it
		position: "relative",
	},
	dock: {
		gridColumn: "1",
		gridRow: "6",
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: space.lg,
		boxSizing: "border-box",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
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
 * Or its last turn ended at the service's limit, and the board has it at work until it goes on.
 * Its answer is read from the feed, so the chat rests only once the feed has that turn whole.
 */
const atWork = (turns: ReadonlyArray<Turn>, working: boolean, sentAfter: number | null): boolean =>
	isWorking(turns) ||
	(working &&
		(turns.length === 0 ||
			(sentAfter !== null && turns.length <= sentAfter) ||
			turns.at(-1)?.capped !== undefined))

/** What the page says, once, while its chat's feed is broken and asked for less often. */
export const CHAT_FEED_BROKEN =
	"Can't hear this chat right now. kira keeps trying, less often the longer it takes."

/**
 * Says what was written to a chat this person can't open any more did not go: its words, with a way
 * to copy them, and the names of the files picked for it, which are still where they were picked.
 */
export const notSentToast = (chat: string, text: string, files: ReadonlyArray<string>) => {
	const words = text.trim()
	return showToast({
		id: `chat:not-sent:${chat}`,
		title: "Your message wasn't sent. This chat isn't open to you any more.",
		variant: "danger",
		description: [
			...(words === "" ? [] : [`You wrote: “${words}”.`]),
			...(files.length === 0 ? [] : [`You attached: ${new Intl.ListFormat("en").format(files)}.`]),
		].join(" "),
		timeout: UNTIL_CLOSED,
		...(words === "" ? {} : { action: { label: "Copy", event: COPY_WORDS, detail: [text] } }),
	})
}

/** What it says instead once the agent service has no such conversation, and how to go on. */
export const chatGone = (main: boolean) =>
	`The agent service no longer has this conversation. To go on, ${main ? "choose Reset conversation in the ⋯ menu above" : "start a new conversation"}.`

/** What the host says a turn ended with when it stopped at a spending limit. */
const LIMIT_STOPS: ReadonlySet<string> = new Set(["budget_reached", "budget_unavailable"])

/** Why a paused bot's box takes nothing, and where it goes on: its settings, which only its person changes. */
export const pausedWords = (name: string, mine: boolean) =>
	`${name} is paused. ${mine ? "Resume it in its settings." : "Only its person can resume it."}`

const FindInput = Html.ref("BotChat.find", "input")
const FindButton = Html.ref("BotChat.openFind", "button")
const ChatMessage = UiSchema.TaggedEnum({
	Pin: { turn: Schema.String, pinned: Schema.Boolean },
	OpenedFind: {},
	ClosedFind: {},
	ChangedFind: { query: Schema.String },
	MovedFind: { by: Schema.Int },
	SentMessage: {
		text: Schema.String,
		files: Schema.Array(Schema.String),
		request: Schema.String,
		/** the composer's name for the message, the same when it is sent again */
		said: Schema.optional(Schema.String),
		/** Stop and send: the run is stopped first */
		interrupts: Schema.Boolean,
		/** while the bot works: steering its turn, or waiting for it to end */
		how: Schema.optional(Schema.Literals(["steer", "queue"])),
	},
	Attached: {
		ids: Schema.Array(Schema.String),
		added: HeldFiles,
	},
	RequestedStop: {},
	/** Ask again pressed: the words that began the last turn go as a new message */
	AskedAgain: { text: Schema.String },
	/** Edit pressed: the words that began the last turn are put in the box, to change and send */
	Edited: { text: Schema.String },
	/** Quote pressed: words of an answer, or all of it, go in the box after what is written, as quoted */
	Quoted: { text: Schema.String },
	/** the bot is told its person's answer to what it held: not the composer's message */
	ToldAnswer: { text: Schema.String },
	/** a waiting message was taken back: its words go back in the box */
	TookBack: { given: Given },
	Sent: { error: Schema.NullOr(Schema.String) },
	/** a message's send ended, by the composer's name for it: it went, or not, with why */
	SentTo: {
		text: Schema.String,
		released: Schema.Array(Schema.String),
		request: Schema.String,
		error: Schema.NullOr(Schema.String),
	},
	/** the chat is not this person's to read any more: its page, and the box, are gone */
	Closed: {},
	/** what the box still held when it went */
	FoundDraft: { text: Schema.String },
	ClickedRetry: {},
	/** its bot could not be made, so the chat can't start: the bot is tried again */
	ClickedRetryBot: { bot: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** a bot is asked to join this conversation: the chat grows into a group of theirs */
	OpenedAddBot: { open: Schema.Boolean },
	ClickedAddBot: { bot: Schema.String },
	/** the group made of this chat: the person is taken to it */
	SucceededMakeGroup: { id: Schema.String },
	FailedMakeGroup: { reason: Schema.String },
	ClickedWatch: {},
	ClickedHideBrowser: {},
	/** its person took the browser over, answering the bot's request for it */
	TookBrowser: { ask: Schema.String },
	/** they gave it back, or said they could not: the bot has its answer */
	GaveBrowserBack: {},
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	ToggledThinking: { shown: Schema.Boolean },
	ClickedArchive: {},
	CanceledArchive: {},
	ConfirmedArchive: {},
	/** the chat was put away, or was not and why */
	Archived: { error: Schema.NullOr(Schema.String) },
	/** what was half written there is kept for the next conversation: the page may leave */
	Left: { bot: Schema.String },
	ClickedRestore: {},
	/** a side question written in the box: asked in a conversation of its own, beside this one */
	AskedAside: { text: Schema.String, request: Schema.String, withFiles: Schema.Boolean },
	StartedAside: { chat: Schema.String, request: Schema.String },
	FailedAside: { request: Schema.String, reason: Schema.String },
	/** Files or Commands pressed: it opens beside the conversation, or closes when it was open */
	ToggledBeside: { panel: Beside },
	/** Export pressed: the conversation as shown, as a file of this name */
	ClickedExport: { title: Schema.String, bot: Schema.String },
	/** Call or End call pressed, or the call ended itself */
	ToggledCall: { on: Schema.Boolean },
	/** the call sent what its person said: the page follows the answer as for a message typed */
	Spoke: {},
	/** a menu item that is a link: followed as a link to it would be */
	Followed: { href: Schema.String },
	/** a command's row asked for the turn it ran in */
	ShowedTurn: { turn: Schema.String },
	/** the window turned as narrow as the phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
	ChangedRoom: { tight: Schema.Boolean },
})

/** What the last turn's footer asks of the page: the same functions each time, so no turn is drawn again for them. */
const TURN_MOVES = {
	pin: (turn: string, pinned: boolean) => ChatMessage.Pin({ turn, pinned }),
	again: (text: string) => ChatMessage.AskedAgain({ text }),
	edit: (text: string) => ChatMessage.Edited({ text }),
	quote: (text: string) => ChatMessage.Quoted({ text: quoted(text) }),
}

/** Putting the chat away: not asked, asked whether to, or sent and waiting for its answer. */
const Archiving = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Asking", {}),
	Schema.TaggedStruct("Pending", {}),
])

/** What resetting a conversation does, asked before it is done. */
const RESET_MEANS =
	"The next message you send starts a new conversation. It keeps its memory, its kept files, its automations and watches, and the files it saved as outputs. This conversation's working files stay readable under Earlier conversations."

/** What the agent service does with a conversation's computer, said on its page. */
/** What is said of a bot changed since a conversation began: it reaches only a conversation begun after. */
const CHANGED: Readonly<Record<ChatChange, string>> = {
	skills: "skills",
	model: "model",
	effort: "how hard it thinks",
}

const changedWords = (changed: ReadonlyArray<ChatChange>): string =>
	`Changed since this conversation began: ${new Intl.ListFormat("en").format(changed.map((each) => CHANGED[each]))}. Start afresh to use it.`

export const CONVERSATION_NOTE =
	"This is your conversation with it. It goes on from message to message, and the files it saves are kept."

/** And in a conversation with a teammate's bot: who sees what of it. */
const SHARED_CONVERSATION_NOTE =
	"Only you read it. The bot's person sees what it costs, and like everyone here what the bot changes in kira."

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
	"It leaves your lists. A link to it still opens it, and it can be restored there. What the bot did in kira stays, and can still be put back from history."

/** Said before either, while its bot is at work in it. */
const STOPS_IT = "It is working now: this stops it."

/** What the header's button for a call says. */
const callButton = (calling: boolean): string => (calling ? "End call" : "Call")

/** What the header's button for the browser says. */
const browserButton = (watching: boolean): string =>
	watching ? "Hide the browser" : "Watch the browser"

const sent = Command.match({
	onSuccess: () => ChatMessage.Sent({ error: null }),
	onFailure: (error: string) => ChatMessage.Sent({ error }),
})

/** Its bot's own page. */
const toBot = (bot: string) =>
	Router.push(AppRoute, AppRoute.HostedBot({ params: { id: bot } })).pipe(Command.asNoop)

/** An event's time in milliseconds; null where there is none to read. */
const timeOf = (at: string | undefined): number | null => {
	const time = at === undefined ? Number.NaN : Date.parse(at)
	return Number.isNaN(time) ? null : time
}

const BotChatShown = Html.component({
	name: "BotChat",
	props: Schema.Struct({
		write: Schema.optional(Schema.Boolean),
		turn: Schema.optional(Schema.String),
		reply: Schema.optional(Schema.String),
		id: Schema.String,
	}),
	reads: { looking: lookingSource, now: nowSource },
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		/** the dialog that asks a bot to join this conversation */
		adding: Schema.Boolean,
		/** the message being sent from the composer, which keeps it until this says it went */
		send: Send,
		/**
		 * The words of the send last refused, until another goes: the refusal can take the page, and
		 * its box, away before the box has them back.
		 */
		unsent: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		latest: Schema.String,
		finding: Schema.NullOr(Finding).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/**
		 * How many of its person's messages the feed had told of when this page last sent one, until
		 * that send failed: the board has the bot at work at once, and the feed tells of the message
		 * a little later.
		 */
		sentAfter: Schema.NullOr(Schema.Int),
		/** the words of the message last taken back, for the box to take in */
		given: Schema.NullOr(Given).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** how many times Edit has been pressed: each puts words in the box under a name of its own */
		edits: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** the pictures picked in the composer, by its ids for them, until the message goes */
		held: HeldFiles,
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
		/** the side question last asked here: its own conversation */
		aside: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the header has no room for all its buttons: its menu holds them (onTight) */
		tight: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** its person is on a call with the bot */
		calling: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	// a call that was left is over: Back and a reload open nobody's microphone
	restore: (model) => ({ ...model, calling: false }),
	message: ChatMessage,
	queries: {
		pins: { query: BotReplyPins, args: () => ({}) },
		chat: {
			query: BotChatGet,
			args: ({ props }) => ({ id: props.id }),
			onChange: (chat) => (refusedAs(chat, "NotFound") ? ChatMessage.Closed() : undefined),
		},
		costs: { query: BotChatCosts, args: ({ props }) => ({ id: props.id }) },
		// how it stands to its monthly limit, for the line that says it stopped at one
		spend: {
			query: BotSpend,
			// asked only once a turn says it stopped at one
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(stillOpen(queries.chat))
				return chat === undefined ||
					!heardIn(queries.feed).events.some((event) => LIMIT_STOPS.has(event.text))
					? undefined
					: { bot: chat.bot }
			},
		},
		thinking: { query: ThinkingShown, args: () => ({}) },
		// what was said in it, followed as it goes. A chat whose run hasn't started has nothing to
		// follow: it is read again until it has
		feed: {
			query: ChatFeedOf,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(stillOpen(queries.chat))
				return chat === undefined || chat.run === null
					? undefined
					: {
							id: chat.id,
							...(Option.getOrElse(stillOpen(queries.thinking), () => false)
								? { thoughts: true }
								: {}),
						}
			},
			restore: false,
			// another chat's words are never shown under this one's name
			dropPrevious: true,
		},
		// the workspace's key prefix: an issue a reply names by its key is a link to it
		me: { query: GetMe, args: () => ({}) },
		bots: { query: HostedBots, args: () => ({}) },
		// a teammate's chat is with a bot shared with them: its name and face are there
		shared: { query: HostedBotsShared, args: () => ({}) },
		// its bot is in neither: retired or deleted, its name and face are there, and how it stands
		retired: {
			query: HostedBotsRetired,
			args: ({ queries }) => {
				const bot = Option.getOrUndefined(stillOpen(queries.chat))?.bot
				const own = Option.getOrUndefined(stillOpen(queries.bots))
				const shared = Option.getOrUndefined(stillOpen(queries.shared))
				return bot === undefined ||
					own === undefined ||
					shared === undefined ||
					[...own, ...shared].some((each) => each.id === bot)
					? undefined
					: {}
			},
		},
		// whether the machine it runs on is up: read only of one on a machine, and not over there
		machines: {
			query: Machines,
			args: ({ queries }) =>
				Option.getOrUndefined(stillOpen(queries.chat))?.place?.over === false ? {} : undefined,
		},
		// the skills its slash commands name: not asked where no bot has any
		skills: {
			query: SkillsOf,
			args: ({ queries }) =>
				[
					...Option.getOrElse(stillOpen(queries.bots), () => []),
					...Option.getOrElse(stillOpen(queries.shared), () => []),
				].some(
					(each) =>
						each.id === Option.getOrUndefined(stillOpen(queries.chat))?.bot &&
						each.skills.length > 0,
				)
					? { archived: false }
					: undefined,
		},
		// what became of what it held for a yes: a held call waits only while its approval does
		approvals: { query: ApprovalsPastOf, args: () => ({ take: 50 }) },
		// what its calls made or changed in kira, as the door answered them: its cards
		made: {
			query: BotChatMadeOf,
			args: ({ props, queries }) => {
				const asked = askedOf(doorAnswers(heardIn(queries.feed).events))
				return asked === undefined ? undefined : { id: props.id, asked }
			},
		},
		// what the bot left for its person, read again after each turn that ended
		files: {
			query: BotChatFiles,
			args: ({ props, queries }) => {
				const { events, preview } = heardIn(queries.feed)
				return (Option.getOrUndefined(stillOpen(queries.chat))?.run ?? null) === null
					? undefined
					: {
							id: props.id,
							turns: turnsOf(events, preview, undefined, "a bot's chat").filter(
								(turn) => turn.endedAt !== null,
							).length,
						}
			},
		},
	},
}).make({
	init: () => ({
		error: null,
		adding: false,
		send: NOT_SENT,
		unsent: "",
		latest: "",
		finding: null,
		sentAfter: null,
		given: null,
		edits: 0,
		held: [],
		watching: false,
		holding: null,
		title: null,
		archiving: { _tag: "Idle" },
		beside: "none",
		aside: null,
		narrow: false,
		tight: false,
		calling: false,
	}),
	subscriptions: () => [
		onNarrow((narrow) => ChatMessage.ChangedWidth({ narrow })),
		onTight((tight) => ChatMessage.ChangedRoom({ tight })),
	],
	update: ($, message) => {
		const chat = Option.getOrUndefined(stillOpen($.queries.chat))
		return ChatMessage.match(message, {
			Pin: ({ turn, pinned }) =>
				$.run(
					PinBotReply.make({ chat: $.props.id, turn, pinned }).pipe(
						settledAs((reason) => ChatMessage.Settled({ reason })),
					),
				),
			OpenedFind: () =>
				$.evolve({ finding: { query: "", turn: null, occurrence: 0 } }).run(
					HtmlCommand.focus(FindInput, () => Component.noop),
				),
			ClosedFind: () =>
				$.evolve({ finding: null }).run(HtmlCommand.focus(FindButton, () => Component.noop)),
			ChangedFind: ({ query }) => $.evolve({ finding: { query, turn: null, occurrence: 0 } }),
			MovedFind: ({ by }) => {
				const finding = $.model.finding
				if (finding === null) {
					return $.model
				}
				const feed = heardIn($.queries.feed)
				const { hits, index } = findIn(
					turnsOf(feed.events, feed.preview, undefined, "a bot's chat"),
					feed,
					finding,
				)
				const hit = hits[(index + by + hits.length) % hits.length]
				return hit === undefined
					? $.model
					: $.evolve({ finding: { ...finding, turn: hit.turn, occurrence: hit.occurrence } }).run(
							HtmlCommand.scrollIntoView(TurnAt.at(hit.turn), () => Component.noop, {
								block: "start",
							}),
						)
			},
			SentMessage: ({ text, files, request, said, interrupts, how }) => {
				const pictures = filesFor($.model.held, files)
				if (pictures === null) {
					return $.evolve({ send: sendEnded(request, missingPicture) })
				}
				return text.trim() === "" && pictures.length === 0
					? $.evolve({ send: sendEnded(request, null) })
					: $.evolve({
							error: null,
							send: { _tag: "Pending", request },
							latest: (sends) => String(Number(sends || "0") + 1),
							sentAfter: heardOf(heardIn($.queries.feed).events),
						}).run(
							SendToBot.make({
								id: $.props.id,
								text,
								files: pictures,
								...(interrupts ? { interrupt: true } : {}),
								...(how === undefined || interrupts ? {} : { how }),
								// one that stops the run first would, sent again, stop its own turn and then be no new message
								...(said === undefined || interrupts ? {} : { said }),
							}).pipe(
								Command.match({
									onSuccess: () =>
										ChatMessage.SentTo({ text, request, error: null, released: files }),
									onFailure: (error: string) =>
										ChatMessage.SentTo({ text, request, error, released: [] }),
								}),
							),
						)
			},
			AskedAside: ({ text, request, withFiles }) =>
				chat === undefined || text === "" || withFiles
					? $.evolve({
							send: sendEnded(
								request,
								withFiles
									? "A side question goes with words alone. Take the files off first."
									: "Write the question after /aside.",
							),
						})
					: $.evolve({ error: null, send: { _tag: "Pending", request } }).run(
							StartBotChat.make({ bot: chat.bot, text, asideOf: chat.id }).pipe(
								Command.match({
									onSuccess: ({ id }) => ChatMessage.StartedAside({ chat: id, request }),
									onFailure: (failure) =>
										ChatMessage.FailedAside({ request, reason: failureText(failure) }),
								}),
							),
						),
			StartedAside: ({ chat: aside, request }) =>
				$.evolve({ send: sendEnded(request, null), aside, beside: "aside" }),
			FailedAside: ({ request, reason }) => $.evolve({ send: sendEnded(request, reason) }),
			// it went: its files are let go of. It did not: the composer keeps it, and says why
			SentTo: ({ text, request, error, released }) => {
				const ended = $.evolve({
					send: sendEnded(request, error),
					unsent: error === null ? "" : text,
					held: withoutSent($.model.held, released),
					sentAfter: error === null ? $.model.sentAfter : null,
				})
				return error !== null && refusedAs($.queries.chat, "NotFound")
					? ended.send(ToastProvider, notSentToast($.props.id, text, namesOf($.model.held)))
					: ended
			},
			Closed: () => {
				const key = keptAs($.queries.me, `bot-chat:${$.props.id}`).draftKey
				return key === undefined
					? $.model
					: $.run(
							ReadDraft.make({ key }).pipe(Command.map((text) => ChatMessage.FoundDraft({ text }))),
						)
			},
			FoundDraft: ({ text }) => {
				const words = text.trim() === "" ? $.model.unsent : text
				const files = namesOf($.model.held)
				return words.trim() === "" && files.length === 0
					? $.model
					: $.send(ToastProvider, notSentToast($.props.id, words, files))
			},
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			// said for its person, beside whatever they are writing: the composer's own send is not touched
			TookBack: ({ given }) => $.evolve({ given }),
			// the last turn's words go once more, as a new message beneath the answer
			AskedAgain: ({ text }) =>
				$.evolve({
					error: null,
					latest: (sends) => String(Number(sends || "0") + 1),
					sentAfter: heardOf(heardIn($.queries.feed).events),
				}).run(SendToBot.make({ id: $.props.id, text, files: [] }).pipe(sent)),
			// ... or are put in the box to change first: a new put each press, so a box cleared takes them again
			Edited: ({ text }) =>
				$.evolve({ given: { id: `edit:${$.model.edits + 1}`, text }, edits: $.model.edits + 1 }),
			Quoted: ({ text }) =>
				$.evolve({
					// on a phone the panel is over the box the words went into
					beside: $.model.narrow ? "none" : $.model.beside,
					given: { id: `edit:${$.model.edits + 1}`, text, after: true },
					edits: $.model.edits + 1,
				}),
			ToldAnswer: ({ text }) =>
				$.evolve({
					error: null,
					latest: (sends) => String(Number(sends || "0") + 1),
					sentAfter: heardOf(heardIn($.queries.feed).events),
				}).run(SendToBot.make({ id: $.props.id, text, files: [] }).pipe(sent)),
			ToggledCall: ({ on }) => $.evolve({ calling: on }),
			Spoke: () =>
				$.evolve({
					error: null,
					latest: (sends) => String(Number(sends || "0") + 1),
					sentAfter: heardOf(heardIn($.queries.feed).events),
				}),
			RequestedStop: () =>
				$.evolve({ error: null }).run(SendToBot.make({ id: $.props.id, text: null }).pipe(sent)),
			Sent: ({ error }) => $.evolve({ error }),
			ClickedRetry: () =>
				$.evolve({ error: null }).run(
					RetryBotChat.make({ id: $.props.id }).pipe(
						settledAs((reason) => ChatMessage.Settled({ reason })),
					),
				),
			ClickedRetryBot: ({ bot }) =>
				$.evolve({ error: null }).run(
					RetryHostedBot.make({ id: bot }).pipe(
						settledAs((reason) => ChatMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) => $.evolve({ error: reason }),
			OpenedAddBot: ({ open }) => $.evolve({ adding: open }),
			ClickedAddBot: ({ bot }) => {
				const chat = Option.getOrUndefined(stillOpen($.queries.chat))
				const bots = Option.getOrElse(stillOpen($.queries.bots), () => [])
				const mine = Option.getOrElse(stillOpen($.queries.shared), () => [])
				const nameOf = (id: string) =>
					[...bots, ...mine].find((each) => each.id === id)?.name ?? "the bot"
				if (chat === undefined || chat.main !== true) {
					return $.model
				}
				return $.evolve({ adding: false }).run(
					MakeGroup.make({
						title: `${nameOf(chat.bot)} and ${nameOf(bot)}`,
						bots: [chat.bot, bot],
						lead: chat.bot,
						chats: [chat.id],
					}).pipe(
						Command.match({
							onSuccess: (id: string) => ChatMessage.SucceededMakeGroup({ id }),
							onFailure: (reason: string) => ChatMessage.FailedMakeGroup({ reason }),
						}),
					),
				)
			},
			FailedMakeGroup: ({ reason }) => $.evolve({ error: reason }),
			SucceededMakeGroup: ({ id }) =>
				$.run(Router.replace(AppRoute, AppRoute.BotGroup({ params: { id } })).pipe(Command.asNoop)),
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
			ToggledThinking: ({ shown }) =>
				$.run(ShowThinking.make({ shown }).pipe(Command.map(() => Component.noop))),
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
			// put away, it is out of the person's way: they land on its bot's page, whose box has the
			// words they had half written here
			Archived: ({ error }) => {
				if (error !== null || chat === undefined) {
					return $.evolve({ archiving: { _tag: "Idle" }, error })
				}
				const from = keptAs($.queries.me, `bot-chat:${$.props.id}`).draftKey
				const to = keptAs($.queries.me, `new-chat:${chat.bot}`).draftKey
				return $.run(
					from === undefined || to === undefined
						? toBot(chat.bot)
						: MoveDraft.make({ from, to }).pipe(Command.as(ChatMessage.Left({ bot: chat.bot }))),
				)
			},
			Left: ({ bot }) => $.run(toBot(bot)),
			ClickedRestore: () =>
				$.evolve({ error: null }).run(
					EditBotChat.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(
						settledAs((reason) => ChatMessage.Settled({ reason })),
					),
				),
			Followed: ({ href }) => $.run(FollowLink.make({ href }).pipe(Command.asNoop)),
			ToggledBeside: ({ panel }) =>
				$.evolve({ beside: (open) => (open === panel ? "none" : panel) }),
			// not while the feed is broken: the file would miss what came since, and not say so
			ClickedExport: ({ title, bot }) => {
				const { events, lost } = heardIn($.queries.feed)
				const turns = turnsOf(events, null, undefined, "a bot's chat")
				return lost || turns.length === 0
					? $.model
					: $.run(
							ExportConversation.make({
								name: exportName(title),
								text: conversationText(title, bot, turns),
							}).pipe(Command.asNoop),
						)
			},
			// on a phone the panel lies over the conversation: it closes to show the turn
			ShowedTurn: ({ turn }) =>
				$.evolve({ beside: $.model.narrow ? "none" : $.model.beside }).run(
					HtmlCommand.scrollIntoView(TurnAt.at(turn), () => Component.noop, { block: "start" }),
				),
			ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			ChangedRoom: ({ tight }) => $.evolve({ tight }),
		})
	},
	head: ($) => {
		const chat = Option.getOrUndefined(stillOpen($.queries.chat))
		return [Head.title(chat?.title.trim() || "Chat")]
	},
	view: keptDrawn((h, model) => {
		const chat = Option.getOrUndefined(stillOpen(h.queries.chat))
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
		const looking = lookingOf(h)
		const { events, preview, lost, gone } = heardIn(h.queries.feed)
		const bot = [
			...Option.getOrElse(stillOpen(h.queries.bots), () => []),
			...Option.getOrElse(stillOpen(h.queries.shared), () => []),
		].find((each) => each.id === chat.bot)
		// retired or deleted, the conversation is read and not changed: no box to write in, nothing to
		// answer, reset or put away
		const ended =
			bot === undefined
				? Option.getOrElse(stillOpen(h.queries.retired), () => []).find(
						(each) => each.id === chat.bot,
					)
				: undefined
		// on a machine its bot was moved from, or where its agent stopped: read, and gone on with elsewhere
		const over = ended === undefined && chat.place?.over === true
		// ... or archived: what its bot began there would be stopped, so it is restored first
		const closed = ended !== undefined || over || chat.archived === true
		const faced: Faced | undefined = bot ?? ended
		const name = bot?.name ?? ended?.name ?? "Your bot"
		const costs = Option.getOrElse(stillOpen(h.queries.costs), () => [])
		// a stop at its spending limit says how the limit stands and where to raise it: its person's page
		// has the field, so a teammate is told who can
		const standing = Option.getOrUndefined(stillOpen(h.queries.spend))?.standing
		const mine =
			!looking &&
			Option.getOrElse(stillOpen(h.queries.bots), () => []).some((each) => each.id === chat.bot)
		const limitSays = !events.some((event) => LIMIT_STOPS.has(event.text))
			? undefined
			: `${
					standing?._tag === "Reached" && standing.why === "reached"
						? `${limitWords(standing.spent)} of its monthly limit of ${limitWords(standing.limit)} is spent, counted since the limit was set. `
						: standing?._tag === "Reached"
							? `With a monthly limit higher than ${limitWords(standing.limit)}, only its other conversations go on. `
							: ""
				}${mine ? "" : "Only its person can raise the limit."}`
		const limitTo = mine ? botSettingsHref(chat.bot, "costs") : null
		// a bot asked to join: this conversation grows into a group of theirs, words kept here
		const joiners = Option.getOrElse(stillOpen(h.queries.bots), () => []).filter(
			(each) => each.state !== "failed" && each.id !== chat.bot,
		)
		// a group is of the person's own bots: a teammate's shared bot's conversation grows none
		const ownConversation =
			!looking &&
			Option.getOrElse(stillOpen(h.queries.bots), () => []).some((each) => each.id === chat.bot)
		// a row, not a dialog: the page's archive ask keeps the frame of its own
		const addBot = h.div.attrs(sx(styles.tools)).children(
			Button(h, { size: "sm", emphasis: "ghost" })
				.attrs({
					"aria-expanded": model.adding ? "true" : "false",
					"aria-haspopup": "true",
				})
				.on("click", ChatMessage.OpenedAddBot({ open: !model.adding }))
				.children(model.adding ? "Close" : "Add a bot"),
			model.adding &&
				joiners.length === 0 &&
				h.span
					.attrs({ role: "status", ...sx(styles.note) })
					.children("No other bot of yours is free to join. Make another bot first."),
			model.adding &&
				joiners.map((each) =>
					Button(h, { size: "sm", emphasis: "ghost" })
						.key(each.id)
						.attrs({ "aria-label": `Add ${each.name} to this conversation` })
						.on("click", ChatMessage.ClickedAddBot({ bot: each.id }))
						.children(BotFace(h, { bot: each, size: "sm" }), each.name),
				),
		)
		const turns = withAnswers(
			// a machine is not heard while its bot is paused: its feed never tells that the turn was stopped
			turnsOf(
				events,
				preview,
				undefined,
				"a bot's chat",
				closed || (Boolean(chat.place) && bot?.paused === true),
			),
			events,
			Option.getOrElse(stillOpen(h.queries.approvals), () => []),
		)
		const completed = turns.filter((turn) => turn.endedAt !== null).length
		const promptRail = railOf(turns, ({ id }) => `reply-${id}`)
		const found =
			model.finding === null
				? undefined
				: findIn(turns, { events, preview, lost, gone }, model.finding)
		const pins = AsyncResult.isSuccess(h.queries.pins)
			? new Set(h.queries.pins.value.filter((pin) => pin.chat === chat.id).map((pin) => pin.turn))
			: undefined
		const target =
			model.finding !== null
				? found?.current?.turn
				: !lost && (h.props.turn !== undefined || h.props.reply !== undefined)
					? turns.find((turn) =>
							h.props.turn !== undefined
								? turn.id === h.props.turn
								: turn.state === "done" &&
									turn.endSeq !== null &&
									String(turn.endSeq) === h.props.reply &&
									turn.items.some((item) => item._tag === "Text"),
						)?.id
					: undefined
		// once the bot has opened its browser, its person can watch it, and take over
		const browsed = browserUsed(events)
		// who has it: the bot, or its person asked to take over, or taken over
		const hand = handOf(handoffOf(events), model.holding)
		// each call by the tool it called: its words are said from that name
		const tools = new Map(events.map((event) => [event.id, event.tool]))
		// the cards under a group of calls: what those calls made
		const answers = doorAnswers(events)
		const inKira = Option.getOrElse(stillOpen(h.queries.made), () => [])
		const madeOf = (calls: ReadonlyArray<{ readonly id: string }>) => madeBy(inKira, answers, calls)
		// one state at a time: what the board holds, with the feed's word on whether it is at work
		const seen = chatLifeSeen(
			chatLifeOf(chat),
			atWork(turns, chatLifeOf(chat)._tag === "Working", model.sentAfter),
		)
		// it waits for its bot, which could not be made: nothing starts until the bot is tried again
		const unmade = seen._tag === "Starting" && bot?.state === "failed"
		const life: ChatLife = unmade
			? { _tag: "NotStarted", why: bot.failure ?? `The agent service couldn't make ${name}.` }
			: seen
		// a message of this page's is on its way and the feed has yet to tell of it: Try again waits for it
		const sending = model.sentAfter !== null && heardOf(events) <= model.sentAfter
		const starting = life._tag === "Starting"
		const working = life._tag === "Working" || starting
		// SEEN: its computer stopped in the middle of an answer, and the page said "Working" for as long
		// as it was away. One that has yet to start says for itself that it waits
		const computerAway =
			chat.run === null || !chat.place
				? undefined
				: Option.getOrElse(stillOpen(h.queries.machines), () => []).find(
						(each) => each.id === bot?.engine?.machine && !each.online,
					)?.name
		const away = closed ? undefined : computerAway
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
		// what the agent service has none of, once the bot was told: said where it was found out
		const lacking = ended === undefined ? lacksWords(hostLacks(events)) : null
		// said once, before the first word, and gone with it
		const notes = [
			ended === undefined && chat.main === true && turns.length === 0 && !gone
				? Option.getOrElse(stillOpen(h.queries.shared), () => []).some(
						(each) => each.id === chat.bot,
					)
					? `${CONVERSATION_NOTE} ${SHARED_CONVERSATION_NOTE}`
					: CONVERSATION_NOTE
				: null,
			lacking,
		].filter((note) => note !== null)
		const browserShown = ended === undefined && (browsed || model.watching)
		const exportable = turns.length > 0 && !lost
		const callable =
			canCall() &&
			!looking &&
			!closed &&
			bot?.paused !== true &&
			!starting &&
			life._tag !== "NotStarted" &&
			!gone
		const calling = callable && model.calling
		// what the header has no room for, or does not need to show: short of room it holds the buttons too
		const thinking = Option.getOrElse(stillOpen(h.queries.thinking), () => false)
		const entries = chatMenu({
			narrow: model.tight,
			main: chat.main === true,
			ended: ended !== undefined,
			archived: chat.archived === true,
			looking,
			exportable,
			thinking: chat.run === null ? null : thinking,
			browser: browserShown ? browserButton(model.watching) : null,
			call: callable ? callButton(calling) : null,
			addBot: chat.main === true && ownConversation && ended === undefined && !chat.archived,
		})
		const picked = (value: string): typeof ChatMessage.Type => {
			switch (value) {
				case "browser":
					return model.watching ? ChatMessage.ClickedHideBrowser() : ChatMessage.ClickedWatch()
				case "call":
					return ChatMessage.ToggledCall({ on: !calling })
				case "library":
				case "commands":
					return ChatMessage.ToggledBeside({ panel: value })
				case "add-bot":
					return ChatMessage.OpenedAddBot({ open: true })
				case "thinking":
					return ChatMessage.ToggledThinking({ shown: !thinking })
				case "export":
					return ChatMessage.ClickedExport({
						title: chat.main === true ? `Conversation with ${name}` : chat.title,
						bot: name,
					})
				case "archive":
					return ChatMessage.ClickedArchive()
				case "earlier":
					return ChatMessage.Followed({ href: botEarlierHref(chat.bot) })
				default:
					return ChatMessage.Followed({ href: botSettingsHref(chat.bot) })
			}
		}
		// keyed: the notes above them come and go, and without a key these were made again when one
		// did, with the words being typed lost
		const viewport = h.div.key("viewport").attrs(sx(styles.viewport))
		const dock = h.div.key("dock").attrs(sx(styles.dock))
		return h.div.attrs(sx(styles.chat, model.beside !== "none" && styles.withPanel)).children(
			// this is where the person is: Bots opens here next time
			ConversationOpened(h, { key: `opened:${chat.id}`, props: { id: chat.id } }),
			// the hidden sidebar comes back from the row's start, as a page's bar has it
			h.header.attrs(sx(styles.header)).children(
				ShowSidebarButton(h),
				h.a
					.attrs({ href: hostedBotHref(chat.bot), ...sx(styles.back) })
					.children(
						faced !== undefined && BotFace(h, { bot: faced, size: "sm", doing, now }),
						name,
					),
				// the conversation is the bot's one with this person: it has no title of its own, and a
				// phone has the room for the bot's name and how it stands
				chat.place &&
					!model.narrow &&
					h.span
						.attrs({
							title:
								"Runs on your own computer. It takes no files there yet, and has none of its connected apps or skills.",
							...sx(...factLook()),
						})
						.children(`${chat.place.tool} on ${chat.place.machine}`),
				chat.main === true
					? !model.narrow && h.span.attrs(sx(styles.title)).children("Your conversation")
					: h.input
							.attrs({
								type: "text",
								"aria-label": "Title",
								// put away, it is read as it was: restored, it is renamed again
								readonly: chat.archived === true || ended !== undefined || looking ? "" : undefined,
								...sx(record.field, styles.title),
							})
							.value(model.title ?? chat.title)
							.on("input", ({ value }) => ChatMessage.TypedTitle({ title: value }))
							.on("change", ({ value }) => ChatMessage.ChangedTitle({ title: value })),
				// how it stands, as a Code session's header says its facts
				h.span
					.attrs(sx(...factLook()))
					.children(
						FrameIcon(h, closed ? "archive" : "pulse", 12),
						ended !== undefined
							? ended.stay === "retired"
								? "Retired"
								: "Deleted"
							: chat.archived === true
								? "Archived"
								: over
									? "Over"
									: state,
					),
				h.div.attrs(sx(styles.tools)).children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.ref(FindButton)
						.attrs({
							"aria-label": "Find in conversation",
							"aria-expanded": model.finding !== null ? "true" : "false",
						})
						.on(
							"click",
							model.finding === null ? ChatMessage.OpenedFind() : ChatMessage.ClosedFind(),
						)
						.children("Find"),
					callable &&
						!model.tight &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ title: `Talk with ${name} aloud` })
							.on("click", ChatMessage.ToggledCall({ on: !calling }))
							.children(callButton(calling)),
					chat.main === true && ownConversation && !model.tight && addBot,
					browserShown &&
						!model.tight &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-pressed": model.watching ? "true" : "false",
								title: BROWSER_NOTE,
							})
							.on(
								"click",
								model.watching ? ChatMessage.ClickedHideBrowser() : ChatMessage.ClickedWatch(),
							)
							.children(browserButton(model.watching)),
					FilesButton(h, {
						key: "files-button",
						props: { open: model.beside === "files" },
						onEmit: () => ChatMessage.ToggledBeside({ panel: "files" }),
					}),
					!model.tight && besideButton(h, "library", model.beside),
					!model.tight && besideButton(h, "commands", model.beside),
					!model.tight &&
						chat.main === true &&
						ended === undefined &&
						ButtonLink(h, botSettingsHref(chat.bot), { size: "sm", emphasis: "ghost" }).children(
							"Settings",
						),
					// a put-away chat is put back at once, where it is read
					ended === undefined &&
						chat.archived === true &&
						!looking &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ChatMessage.ClickedRestore())
							.children("Restore"),
					entries.length > 0 &&
						Menu(h, {
							key: "chat-more",
							props: {
								label: "More about this conversation",
								iconOnly: true,
								emphasis: "ghost",
								size: "sm",
								align: "end",
								entries,
							},
							onEmit: only({
								RequestedPick: ({ value }) => picked(value),
							}),
						}),
				),
			),
			h.div
				.key("above")
				.attrs(sx(styles.above))
				.children(
					// a phone's header has no room to say it there
					chat.place &&
						model.narrow &&
						h.div
							.attrs(sx(styles.beside))
							.children(
								h.p
									.attrs(sx(styles.note))
									.children(
										`On your own computer: ${chat.place.tool} on ${chat.place.machine}. It takes no files there yet, and has none of its connected apps or skills.`,
									),
							),
					// where the header has no room for it: the menu opens it, and it sits under the header
					model.tight &&
						model.adding &&
						chat.main === true &&
						ownConversation &&
						h.div.attrs(sx(styles.beside)).children(addBot),
					chat.asideOf !== null &&
						h.div
							.attrs(sx(styles.beside))
							.children(h.p.attrs(sx(styles.note)).children(ASIDE_NOTE)),
					// said once, before the first word: a conversation under way needs no paragraph
					(turns.length === 0 || lacking !== null) &&
						notes.length > 0 &&
						h.div
							.attrs(sx(styles.beside))
							.children(h.p.attrs(sx(styles.note)).children(notes.join(" "))),
					// what its bot changed since it began, that only a conversation begun after it has: said once, with the way
					ended === undefined &&
						chat.main === true &&
						chat.archived !== true &&
						(chat.changed?.length ?? 0) > 0 &&
						h.div
							.attrs({ role: "status", ...sx(styles.beside) })
							.children(
								h.p.attrs(sx(styles.note)).children(changedWords(chat.changed ?? [])),
								!looking &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", ChatMessage.ClickedArchive())
										.children("Start afresh"),
							),
					model.finding === null &&
						h.props.turn !== undefined &&
						target === undefined &&
						AsyncResult.isSuccess(h.queries.feed) &&
						// a conversation that is gone says so itself
						!gone &&
						h.div
							.attrs({ role: "status", ...sx(styles.beside) })
							.children(
								h.p
									.attrs(sx(styles.note))
									.children(
										lost
											? "Waiting for the conversation to reconnect."
											: "This reply is unavailable.",
									),
							),
				),
			model.finding !== null &&
				found !== undefined &&
				h.div.attrs({ role: "search", ...sx(styles.find) }).children(
					Input(h, { style: styles.findInput })
						.ref(FindInput)
						.attrs({ "aria-label": "Find in conversation", placeholder: "Find in loaded messages" })
						.value(model.finding.query)
						.on("input", ({ value }) => ChatMessage.ChangedFind({ query: value }))
						.on("keydown", ({ key, shift, composing }) =>
							composing
								? undefined
								: key === "Escape"
									? ChatMessage.ClosedFind()
									: key === "Enter"
										? ChatMessage.MovedFind({ by: shift ? -1 : 1 })
										: undefined,
						),
					h.span
						.attrs({ role: "status", ...sx(styles.note) })
						.children(
							(found.hits.length === 0
								? "0"
								: String(found.index + 1) + " of " + found.hits.length) +
								" in loaded messages" +
								(lost ? " · Feed interrupted" : ""),
						),
					...([-1, 1] as const).map((by) =>
						Button(h, { size: "sm" })
							.attrs({ disabled: found.current === undefined ? "" : undefined })
							.on("click", ChatMessage.MovedFind({ by }))
							.children(by === 1 ? "Next" : "Previous"),
					),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", ChatMessage.ClosedFind())
						.children("Close find"),
				),
			ended === undefined &&
				(model.watching || (hand._tag !== "Agent" && !looking)) &&
				h.div.attrs(sx(styles.browser)).children(
					hand._tag !== "Agent" &&
						!looking &&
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
			viewport.children(
				ConversationViewport(h, {
					key: h.props.id,
					props: {
						label: `Chat with ${name}`,
						...(target === undefined ? {} : { openAt: "reply-" + target }),
						...(model.latest === "" ? {} : { latest: model.latest }),
					},
					slots: {
						content: h.div.attrs(sx(turnLook.transcript)).children(
							// SEEN: a first message to a bot whose computer was away was nowhere on the page, nor
							// that of one that could not start
							turns.length === 0 && typeof chat.first === "string" && saidView(h, chat.first),
							life._tag === "NotStarted" &&
								ended === undefined &&
								InlineNotice(h, {
									tone: "danger",
									text: life.why,
									// a teammate's bot is its person's to try again
									...(looking || (unmade && !mine)
										? {}
										: {
												action: Button(h, { size: "sm" })
													.on(
														"click",
														unmade
															? ChatMessage.ClickedRetryBot({ bot: chat.bot })
															: ChatMessage.ClickedRetry(),
													)
													.children("Try again"),
											}),
								}),
							// it never began, and now it won't
							turns.length === 0 &&
								ended !== undefined &&
								chat.run === null &&
								h.p
									.attrs(sx(styles.note))
									.children(chat.first ? "It never started." : "Nothing was said here."),
							turns.length === 0 &&
								life._tag !== "NotStarted" &&
								!lost &&
								!gone &&
								(ended === undefined || chat.run !== null) &&
								h.p
									.attrs({ role: "status", ...sx(styles.starting) })
									.children(
										h.span.attrs(sx(styles.spinner)),
										starting
											? bot?.state === "making"
												? `${name} is being made…`
												: chat.place
													? `${name} starts here as soon as ${chat.place.machine} takes it up. It waits while that machine is offline.`
													: `Starting ${name}…`
											: "Reading the chat…",
									),
							// each drawn again only when it changed, or the bot's face did
							shownTurns(events, turns, {
								tools,
								costs,
								madeOf,
								answerer: faced === undefined ? undefined : { bot: faced },
								thinking,
							}).map((shown, index) =>
								h.lazy(
									turnView,
									shown,
									chat.id,
									index === turns.length - 1,
									keyPrefixes(h.queries.me),
									!closed && !looking,
									TURN_MOVES,
									sending,
									limitSays,
									limitTo,
									found?.current?.turn === shown.id ? found.current : undefined,
									pins?.has(shown.id),
									calling,
									// one whose computer is away does no work that is known of
									shown.turn.state === "running" && away === undefined ? now : null,
									computerAway !== undefined,
								),
							),
							lost && h.p.attrs(sx(styles.error)).children(CHAT_FEED_BROKEN),
							gone && h.p.attrs(sx(styles.error)).children(chatGone(chat.main === true)),
						),
					},
				}),
				promptRail.length > 0 &&
					PromptRail(h, {
						key: `prompts:${h.props.id}`,
						props: { prompts: promptRail },
						onEmit: ({ turn }) => ChatMessage.ShowedTurn({ turn }),
					}),
				!closed &&
					!looking &&
					QuoteSelection(h, {
						key: `quote:${h.props.id}`,
						onEmit: ({ text }) => ChatMessage.Quoted({ text }),
					}),
			),
			dock.children(
				...chatCards(h, {
					events,
					chat: chat.id,
					bot: chat.bot,
					name,
					files: h.queries.files,
					// one who may only look answers nothing in it
					over: closed || looking,
					asked: turns.at(-1)?.state === "asked",
					waiting: chat.standing === "waiting",
					onTold: (text) => ChatMessage.ToldAnswer({ text }),
				}),
				model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
				// what was written for the bot while it worked and is not read yet: kept by kira, each
				// with a way to take it back, and sent when the bot rests
				ended === undefined &&
					!looking &&
					WaitingMessages(h, {
						key: `waiting:${chat.id}`,
						props: { id: chat.id, tick: model.latest, ended: closed, kind: "bot" },
						onEmit: ({ given }) => ChatMessage.TookBack({ given }),
					}),
				ended !== undefined &&
					InlineNotice(h, {
						tone: "info",
						text: `${name} ${ended.stay === "retired" ? "is retired" : "was deleted"}. You can read this conversation and export it.`,
						action: ButtonLink(h, hostedBotHref(ended.id), {
							size: "sm",
							emphasis: "ghost",
						}).children(`About ${name}`),
					}),
				ended === undefined &&
					!over &&
					chat.archived === true &&
					InlineNotice(h, {
						tone: "info",
						text: looking
							? "This conversation is archived."
							: "This conversation is archived. Restore it to write in it.",
					}),
				away !== undefined &&
					InlineNotice(h, {
						tone: "warning",
						text: `${away} is offline. ${name} can't answer until it is back.`,
					}),
				over &&
					InlineNotice(h, {
						tone: "info",
						text: `This conversation on ${chat.place?.machine ?? "your machine"} is over. You can still read it and export it.`,
						...(looking
							? {}
							: {
									action:
										chat.main === true
											? Button(h, { size: "sm", emphasis: "ghost" })
													.on("click", ChatMessage.ClickedArchive())
													.children("Start afresh")
											: ButtonLink(h, hostedBotHref(chat.bot), {
													size: "sm",
													emphasis: "ghost",
												}).children(`Write to ${name}`),
								}),
					}),
				calling &&
					Call(h, {
						key: `call:${chat.id}`,
						props: {
							chat: chat.id,
							bot: chat.bot,
							name,
							turn: callTurn(latest, preview),
							heard: heardOf(events),
						},
						onEmit: (event) => {
							switch (event._tag) {
								case "Spoke":
									return ChatMessage.Spoke()
								case "Answered":
									return ChatMessage.ToldAnswer({ text: event.tell })
								case "Ended":
									return ChatMessage.ToggledCall({ on: false })
							}
						},
					}),
				!closed &&
					Composer(h, {
						key: h.props.id,
						props: {
							label: `Message ${name}`,
							agentId: `bot-chat-composer:${h.props.id}`,
							given: model.given,
							recall: earlierWords(turns),
							...keptAs(h.queries.me, `bot-chat:${h.props.id}`),
							placeholder: starting
								? `${name} is starting…`
								: working
									? `Tell ${name} something now…`
									: `Reply to ${name}…`,
							busy: working,
							running: working && !starting && !looking,
							// words written while it works can stop it and go, not only queue behind it
							stopAndSend: true,
							// while it works: Enter steers its turn, mod+Enter waits for it to end
							whileRunning: "steer",
							stopLabel: "Stop now",
							disabledReason:
								lookingWords(looking) ??
								(life._tag === "NotStarted"
									? unmade && !mine
										? `${name} didn't start.`
										: `${name} didn't start. Try again above.`
									: life._tag === "Starting"
										? `Wait for ${name} to start.`
										: bot?.paused === true
											? pausedWords(name, mine)
											: null),
							commands: [
								// asked of a conversation that has begun, and never beside another side question
								...(chat.run === null || chat.asideOf !== null || chat.place
									? []
									: [ASIDE_COMMAND]),
								// on its person's computer it has none of them
								...(chat.place ? [] : skillCommands(h.queries.skills, bot?.skills ?? [])),
							],
							hints: false,
							// the caret is in the box as the page opens, or as soon as the box takes words: a
							// chat just begun opens while its bot starts, the box held, and what a person
							// typed next went nowhere (SEEN after a first message from a bot's page). Only
							// where the pointer is fine: on a touch screen the keyboard would cover the chat
							autoFocus:
								life._tag === "Starting" || life._tag === "NotStarted" || bot?.paused === true
									? false
									: h.props.write === true || "fine",
							// pictures picked, pasted or dropped anywhere on the page go with the next message; a
							// machine is not sent them
							attachments: !chat.place && !looking,
							// a mic, where the browser can hear: what is said is written into the box. In a call
							// the microphone is the call's
							dictation: !calling,
							// what was written stays until the send is answered: a send that failed can be sent again
							outcome: sendOutcome(model.send),
							refusalOver: refusalIsOver(model.send, {
								waiting: chat.standing === "waiting",
								working,
							}),
						},
						onEmit: (event) =>
							event._tag === "Sent" && event.command === ASIDE_COMMAND.name
								? ChatMessage.AskedAside({
										text: asideIn(event.text),
										request: event.request ?? "",
										withFiles: (event.files ?? []).length > 0,
									})
								: event._tag === "Sent"
									? ChatMessage.SentMessage({
											text: event.text,
											files: (event.files ?? []).map((file) => file.id),
											// the composer names every send
											request: event.request ?? "",
											...(event.id === undefined ? {} : { said: event.id }),
											interrupts: event.interrupts === true,
											...(event.how === undefined ? {} : { how: event.how }),
										})
									: event._tag === "Attached"
										? ChatMessage.Attached({
												ids: [
													...(event.files ?? []).map((file) => file.id),
													...(event.retained ?? []),
												],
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
					model.beside === "aside" && model.aside !== null
						? AsidePanel(h, {
								key: `aside:${model.aside}`,
								props: { chat: model.aside, bot: name },
								onEmit: ({ text }) => ChatMessage.Quoted({ text: quoted(text) }),
							})
						: model.beside === "files"
							? FilesPanel(h, {
									key: `files:${chat.id}`,
									props: { kind: "bot", session: chat.id, rests: completed },
								})
							: model.beside === "library"
								? LibraryPanel(h, {
										key: `library:${chat.id}`,
										props: {
											of: LibraryOf.Chat({
												chat: chat.id,
												bot: chat.bot,
												turns: completed,
											}),
										},
									})
								: // until its feed has told of anything, what it ran is not known: not "none ran"
									chat.run !== null && events.length === 0 && !lost
									? h.p
											.attrs({ role: "status", ...sx(styles.note) })
											.children("Reading what it ran…")
									: ShellPanel(h, {
											key: `commands:${chat.id}`,
											props: { entries: shellOf(turns), bot: true, unread: lost },
											onEmit: ({ turn }) => ChatMessage.ShowedTurn({ turn }),
										}),
				),
			// mounted only while asked, so a page at rest holds no dialog
			model.archiving._tag !== "Idle" &&
				ConfirmDialog(h, {
					key: "archive-chat",
					open: true,
					title: chat?.main === true ? "Start this conversation afresh?" : "Archive this chat?",
					description: `${chat?.standing === "working" ? `${STOPS_IT} ` : ""}${chat?.main === true ? RESET_MEANS : ARCHIVE_MEANS}`,
					confirmLabel: chat?.main === true ? "Reset" : "Archive",
					confirmDisabled: model.archiving._tag === "Pending",
					onCancel: ChatMessage.CanceledArchive(),
					onConfirm: ChatMessage.ConfirmedArchive(),
				}),
		)
	}),
})

/** What can be read beside the conversation, by name. */
const BESIDE = {
	files: "Files",
	library: "Library",
	commands: "Commands",
	aside: "Side question",
} as const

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

/** One chat with a bot, by id. */
export const BotChatPage = BotChatShown.pipe(Component.provide(keptDraftLayer))
