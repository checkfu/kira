import { lookingOf, lookingSource, lookingWords } from "../Looking.ts"
import type { BotChat } from "@kira/board/HostedBots"
import { keptDrawn } from "../Drawn.ts"
import { formatTokenCount } from "../ui/uicontext/components/domain/Format.ts"
import { NOT_SENT, notSentWords, Send, sendEnded, sendOutcome } from "./Send.ts"
import { BotChoices } from "./Choices.ts"
import { BotFolders } from "./Folders.ts"
import { BotSites } from "./Sites.ts"
import { skillCommands } from "./SkillCommands.ts"
import { modelChoices, modelLabel, modelProvider } from "../Code.ts"
import { CodeModels } from "../CodeRun.ts"
import { BOT_INSTRUCTIONS_MOST, chatLifeOf, chatWord, sharingOf } from "@kira/board/HostedBots"
import { REMADE_SAID_FOR, remadeWords } from "../CodeStart.ts"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { SentFiles } from "@kira/board/SentWith"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	askAnAdmin,
	AutomationsOf,
	BotChats,
	BotSpend,
	BotWatches,
	ConnectionsOf,
	EditHostedBot,
	GetMe,
	HostedBots,
	HostedBotsShared,
	People,
	readFailed,
	RetryHostedBot,
	settledAs,
	SkillsOf,
	StartBotChat,
} from "../Kira.ts"
import { noModels } from "../NoModels.ts"
import type { Failure } from "../kira/Client.ts"
import { keptAs } from "../Drafts.ts"
import {
	CLEAN,
	Kept,
	KEPT,
	leaveAsked,
	Leaving,
	STAYING,
	submitRow,
	typedWords,
	UnsavedText,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
} from "../UnsavedText.ts"
import { AppRoute, automationHref, botChatHref, botsYoursHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { KeepDraft, keptDraftLayer } from "../ui/uicontext/components/KeptDraft.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { part as settings, row } from "../settings/parts.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { botDoing, speakingOf } from "./Doing.ts"
import { Duplicate } from "./Duplicate.ts"
import { SaveFile } from "./SaveFile.ts"
import { BotFace } from "./Face.ts"
import { KeptFiles } from "./KeptFiles.ts"
import { Look } from "./Look.ts"
import { BotTabs } from "./Tabs.ts"
import { part, HOST_UNREACHABLE_BOTS, ModelPicker, notRead } from "./parts.ts"
import { SESSIONS_SHOWN } from "./Sidebar.ts"
import { RETIRE_MEANS, RetireBot, RetiredHome } from "./Retired.ts"
import { CheckIn } from "./Suggestions.ts"
import { BotBackups } from "./Backups.ts"
import { BotEffort } from "./Effort.ts"
import { BotRunsOn } from "./Engine.ts"
import { Spend } from "./Spend.ts"
import { BotConnections } from "./BotConnections.ts"
import { Secrets } from "../ProjectSecrets.ts"
import { ChatApp } from "./ChatApp.ts"
import { Learning } from "./Learning.ts"
import { Memory } from "./Memory.ts"
import { BotPrograms } from "./Programs.ts"
import { Publish } from "./Publish.ts"
import { BotSharing, TOLD_AT, usedByWords } from "./Sharing.ts"
import { BotSkills } from "./Skills.ts"
import { Versions } from "./Versions.ts"
import { VoiceSettings } from "./Voice.ts"
import { Watches } from "./Watches.ts"
import { HoldForNewChat } from "./Chat.ts"
import { standingOf } from "./Yours.ts"
import { plural } from "../Plural.ts"
import { stillOpen } from "../StillOpen.ts"

// One of a person's bots: start a chat with it, go back to an earlier one, change what it was
// told, share it with teammates, or retire it. A bot a teammate shares opens here too: to chat
// with, under whose it is, and to change what it is told.

/**
 * What is true of a bot in a teammate's conversation, whatever its owner set: the code gives a
 * teammate's key no trust (Bots.ts, `admit`), so what the bot writes there is marked as from
 * outside.
 */
const TEAMMATE_TRUST =
	"In a teammate's conversation the bot acts for that teammate, and what it writes is marked as from outside, whatever its owner set."

/** What a bot goes without in a conversation with its person on their own computer, said where each is set. */
const NOT_THERE = {
	apps: "In a conversation with you on your computer it has none of these apps or secrets. They are for what runs on the agent service, such as a watch or a mention.",
	skills:
		"In a conversation with you on your computer it has none of these. They are for what runs on the agent service, such as a watch or a mention.",
	files: "On your computer it takes words alone: files can't be sent to it there yet.",
	costs:
		"What it does on your computer is on your own plan there. It isn't counted here, and the limit doesn't stop it.",
} as const

/** What a bot's chats have used together, in tokens. */
const usedIn = (chats: ReadonlyArray<Pick<BotChat, "tokens">>): number =>
	chats.reduce((sum, chat) => sum + chat.tokens, 0)

/**
 * A bot's use, said: "Used 78.8K tokens in 2 chats." The sum is of every chat, and only a chat
 * whose turn ended since counts were kept has one; when some have none, it says how many of all
 * of them were counted, so its number doesn't read as the chats listed under it ("All 18 chats").
 * SEEN: "Used 228K tokens in 4 chats" above "All 18 chats".
 */
export const usedWords = (chats: ReadonlyArray<Pick<BotChat, "tokens">>): string => {
	const counted = chats.filter((chat) => chat.tokens > 0).length
	const used = formatTokenCount(usedIn(chats))
	return counted === chats.length
		? `Used ${used} tokens in ${plural(counted, "chat")}.`
		: `Used ${used} tokens, counted in ${counted} of its ${chats.length} chats.`
}

const BotMessage = UiSchema.TaggedEnum({
	Sent: { text: Schema.String, files: Schema.Array(Schema.String), request: Schema.String },
	/** the files picked in the composer changed: `ids` are those still there, `added` the new ones */
	Attached: {
		ids: Schema.Array(Schema.String),
		added: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
	},
	/** files went ahead of a chat about to begin: the id to start it with, its first message and they */
	Held: {
		id: Schema.NullOr(Schema.String),
		text: Schema.String,
		attached: SentFiles,
		error: Schema.NullOr(Schema.String),
	},
	Started: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** what is in the composer's box, as it changes */
	Typed: { text: Schema.String },
	/** the words written after Send are kept for the new chat's box: the page moves there */
	Carried: { id: Schema.String },
	ClickedEdit: { instructions: Schema.String },
	TypedInstructions: { value: Schema.String },
	/** a starter above the composer is pressed: its words fill the box */
	PickedStarter: { text: Schema.String },
	/** instructions typed before a reload and not saved: being changed to them again */
	RestoredInstructions: { text: Schema.String },
	ClickedSave: {},
	CanceledEdit: {},
	/** Undo, after Discard: its instructions are being changed to what was let go again */
	UndidDiscard: {},
	ClickedRetry: {},
	PickedModel: { value: Schema.String },
	ModelSaved: { reason: Schema.NullOr(Schema.String) },
	TypedFind: { value: Schema.String },
	ClickedOffer: { offered: Schema.Boolean },
	ClickedRetire: {},
	/** every earlier conversation is listed, not the newest alone */
	ClickedAll: {},
	/** the line under which voice, memory and the chat app are folded */
	ToggledMore: {},
	CanceledRetire: {},
	ConfirmedRetire: {},
	/** it is retired, with how many of its turns could not be stopped; or it is not, and why */
	Retired: { unstopped: Schema.Int, error: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** a move away while its instructions are changed and not saved: asked about first */
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
})

/** Where what the fold holds begins. */
const MoreAt = Html.ref("BotPage.more", "div")

const styles = stylex.create({
	head: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	avatar: { flexShrink: 0 },
	title: { margin: 0, fontSize: font.xl, fontWeight: 600, color: color.fg },
	words: { display: "flex", flexDirection: "column", gap: 2, flexGrow: 1, minWidth: 0 },
	section: { marginBlockStart: 24 },
	// the pick, then in words whose it is
	modelRow: { marginBlockEnd: 16, display: "flex", flexDirection: "column", gap: 4 },
	modelIs: { margin: 0, display: "flex", gap: 8, alignItems: "baseline" },
	sectionTitle: { margin: 0, marginBlockEnd: 8, fontSize: font.base, fontWeight: 600 },
	// a part of a section, under what comes before it
	partTitle: { margin: 0, marginBlock: "16px 8px", fontSize: font.base, fontWeight: 500 },
	// the list of automations it made, each a row that goes to its page
	list: { margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4 },
	madeLink: {
		display: "flex",
		gap: 8,
		alignItems: "baseline",
		color: "inherit",
		textDecoration: "none",
	},
	madeTitle: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	madeState: { fontSize: font.xs, color: color.muted },
	told: {
		margin: 0,
		padding: 12,
		borderRadius: 8,
		backgroundColor: color.raised,
		fontSize: font.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		lineHeight: 1.5,
	},
	// a form's row under what it holds: a little below
	below: { marginBlockStart: 8 },
	composer: { marginBlockStart: 8 },
	now: { marginBlock: "8px 16px" },
	waits: { color: color.warning, fontWeight: 500 },
	// what is looked at now and then, folded: the page is short until it is asked for more
	more: { marginBlockStart: 24 },
	// the words, then the button, with room between: the button is as wide as its words
	opening: {
		marginBlockStart: 8,
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-start",
		gap: 8,
	},
	starters: { display: "flex", flexWrap: "wrap", gap: 8, marginBlockEnd: 8 },
	// the same room above as below: not pressed against the line of what was used
	find: { marginBlockStart: 8, marginBlockEnd: 8 },
})

/**
 * How a chat stands, in a word, as the server last saw it: null when it rests, as most do, so a
 * row says only what is not the usual (working, waiting for you, starting, didn't start).
 */
export const chatState = (
	chat: Pick<BotChat, "run" | "failure" | "standing" | "needs">,
): string | null => {
	const life = chatLifeOf(chat)
	return life._tag === "Resting" ? null : chatWord(life)
}

/**
 * A chat's row: one line as tall as an issue list's row, its title in the issue title's type and
 * how it stands and when it last moved quiet at the end, as an issue's date is (RecordList).
 */
const chatRow = stylex.create({
	row: { minHeight: density.listRow, paddingBlock: 0, boxSizing: "border-box" },
	title: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	end: { flexShrink: 0, whiteSpace: "nowrap" },
})

/**
 * What the page is doing with its bot, one thing at a time: nothing, starting a chat, changing
 * what it was told, or asking whether to retire it. An unsaved change to its instructions stays
 * open under a chat being started and under the question, so those two carry it.
 */
const Mode = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Starting", { draft: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Editing", { text: Schema.String }),
	Schema.TaggedStruct("ConfirmingRetire", { draft: Schema.NullOr(Schema.String) }),
])
type Mode = typeof Mode.Type

const IDLE: Mode = { _tag: "Idle" }

/** What Discard let go of, the instructions being typed: until they are changed again, or brought back with Undo. */
const LetGo = Schema.Union([Kept, Schema.TaggedStruct("Discarded", { text: Schema.String })])

/** What a change to its instructions starts from: a shared bot's draft, which a teammate may have begun, else what it has. */
const latest = (bot: { readonly draft: string | null; readonly instructions: string }): string =>
	bot.draft ?? bot.instructions

/** What its instructions are being changed to, while they are. */
const draftOf = (mode: Mode): string | null => {
	switch (mode._tag) {
		case "Idle":
			return null
		case "Editing":
			return mode.text
		case "Starting":
		case "ConfirmingRetire":
			return mode.draft
	}
}

/** The same mode with its instructions being changed to this, or not being changed. */
const withDraft = (mode: Mode, draft: string | null): Mode => {
	switch (mode._tag) {
		case "Idle":
		case "Editing":
			return draft === null ? IDLE : { _tag: "Editing", text: draft }
		case "Starting":
			return { _tag: "Starting", draft }
		case "ConfirmingRetire":
			return { _tag: "ConfirmingRetire", draft }
	}
}

/** Where a chat's start or the question about retiring leaves the page: at rest, or at its draft. */
const settled = (mode: Mode): Mode => withDraft(IDLE, draftOf(mode))

/** A first message whose chat did not start: the composer is told why, and keeps the message. */
const notStarted = (first: Send, error: string | null): Send =>
	first._tag === "Pending"
		? sendEnded(first.request, error ?? "The chat couldn't be started. Try again.")
		: first

/** What a new bot is offered to begin with: each fills the box, for its person to change and send. */
const STARTERS: ReadonlyArray<{ readonly label: string; readonly text: string }> = [
	{
		label: "Set yourself up",
		text: "Set yourself up: ask me at most four short questions about what I want from you, one at a time. Then write your own instructions from my answers, and suggest a schedule if something should happen regularly.",
	},
	...["Watch my issues", "Summarise my day at 9", "Review pull requests"].map((text) => ({
		label: text,
		text,
	})),
]

/** A chat's start, as the page hears of it. */
const started = Command.match({
	onSuccess: (chat: BotChat) => BotMessage.Started({ id: chat.id, error: null }),
	onFailure: (failure: typeof Failure.Type) =>
		BotMessage.Started({ id: null, error: notSentWords(failure) }),
})

/** The new chat's page. */
const openChat = (id: string) =>
	Router.push(AppRoute, AppRoute.BotChat({ params: { id } })).pipe(Command.asNoop)

/**
 * The words written after Send, kept where the new chat's box reads its draft from, before the page
 * moves there: the move drops this page's box, not them. Nothing written (or no one known): it moves.
 */
const carry = (
	typed: string,
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	id: string,
) => {
	const key = keptAs(me, `bot-chat:${id}`).draftKey
	return typed.trim() === "" || key === undefined
		? openChat(id)
		: KeepDraft.make({ key, text: typed }).pipe(Command.as(BotMessage.Carried({ id })))
}

/** A kept draft let go of: none to let go of until the person is known. */
const letGoHere = (key: string | undefined) =>
	key === undefined ? [] : [KeepDraft.make({ key, text: "" }).pipe(Command.asNoop)]

/** The name of a bot's person, as a teammate reads it. */
const personOf = (
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
	owner: string,
): string => people.find((one) => one.email === owner)?.name ?? "A teammate"

/** The members as sharing asks of them: a viewer can chat with no bot. */
const memberOf = ({
	email,
	name,
	role,
}: {
	readonly email: string
	readonly name: string
	readonly role: string
}) => ({ email, name, ...(role === "viewer" ? { viewer: true } : {}) })

/** How many earlier conversations stand on the page before the rest are asked for. */
const EARLIER_FIRST = 10

/** One bot of the caller's, by id. */
const InstructionsField = Html.ref("BotHome.instructions", "textarea")

const BotHomeShown = Html.component({
	name: "HostedBot",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		mode: Mode,
		/** why the last thing asked did not happen: shown in one place, cleared by the next ask */
		error: Schema.NullOr(Schema.String),
		/** the first message being sent from the composer, which keeps it until the chat has started */
		first: Send,
		/** the model it is being changed to ("" the host's first), while that is on its way */
		picking: Schema.NullOr(Schema.String),
		/** why the last model picked was refused, said under the pick */
		pickFailed: Schema.NullOr(Schema.String),
		/** words a chat's title has, to find it among those listed: "" lists them all */
		find: Schema.String,
		/** the files picked in the composer, by its ids for them, until the chat starts */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
		/** a move away asked about while its instructions are changed and not saved */
		leaving: Leaving,
		/** what Discard let go of, for Undo */
		letGo: LetGo.pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
		/** what is in the composer's box: written after Send, it goes with the page to the new chat */
		typed: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** the starter that filled the box, if one did: the box begins again from its words */
		starter: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** how many of its turns could not be stopped when it was last retired here */
		unstopped: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** whether every earlier conversation is listed, not the newest alone */
		all: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** whether what is looked at now and then (voice, memory, chat app) is shown */
		more: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: BotMessage,
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		// the bots teammates share with the caller: one of these opens here to chat with
		shared: { query: HostedBotsShared, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		// who is writing: a new chat's half-written first message is kept for them alone
		me: { query: GetMe, args: () => ({}) },
		chats: { query: BotChats, args: ({ props }) => ({ bot: props.id }) },
		// what is set on it, to know whether the page is a first one: these are read again by the sections below
		watches: { query: BotWatches, args: ({ props }) => ({ bot: props.id }) },
		// the ones it made from its chat, said on its page under On its own
		automations: { query: AutomationsOf, args: () => ({ archived: false }) },
		connections: { query: ConnectionsOf, args: () => ({}) },
		// the skills the slash commands of its first message name: not asked where it has none
		skills: {
			query: SkillsOf,
			args: ({ props, queries }) =>
				[
					...Option.getOrElse(stillOpen(queries.bots), () => []),
					...Option.getOrElse(stillOpen(queries.shared), () => []),
				].some((each) => each.id === props.id && each.skills.length > 0)
					? { archived: false }
					: undefined,
		},
		// asked of a bot that is here, the reader's own or shared with them
		spend: {
			query: BotSpend,
			args: ({ props, queries }) =>
				[
					...Option.getOrElse(stillOpen(queries.bots), () => []),
					...Option.getOrElse(stillOpen(queries.shared), () => []),
				].some((each) => each.id === props.id)
					? { bot: props.id }
					: undefined,
		},
		// whether the agents' host answers: a page that says nothing looks ready when it is not
		models: { query: CodeModels, args: () => ({}) },
	},
	// the sections a first page folds away and a set-up page shows at once: kept whichever place
	// draws them, so a watch just set, the first thing that unfolds the page, finishes its work
	children: ({ props, queries }) => {
		const own = Option.getOrElse(stillOpen(queries.bots), () => []).find(
			(each) => each.id === props.id,
		)
		const bot =
			own ??
			Option.getOrElse(stillOpen(queries.shared), () => []).find((each) => each.id === props.id)
		const spend = Option.getOrUndefined(stillOpen(queries.spend))
		const mine = own === undefined ? undefined : { bot: own.id, name: own.name }
		const people = stillOpen(queries.people)
		return {
			sharing:
				own !== undefined &&
				Component.child(BotSharing, {
					key: `sharing:${own.id}`,
					props: {
						bot: own.id,
						name: own.name,
						shared: own.shared,
						onComputer: own.engine !== null,
						writesFiles: own.machineFolders.some(({ writes }) => writes !== "no"),
						programsWait: own.programsWait === true,
						people: own.people,
						members: Option.getOrElse(people, () => []).flatMap((each) =>
							each.email !== own.owner &&
							((each.state === "active" && each.role !== "viewer") ||
								own.people.includes(each.email))
								? [memberOf(each)]
								: [],
						),
						...(Option.isSome(people)
							? {}
							: {
									unread: AsyncResult.isFailure(queries.people)
										? ("Failed" as const)
										: ("Loading" as const),
								}),
					},
				}),
			spend:
				bot !== undefined &&
				spend !== undefined &&
				Component.child(Spend, {
					key: `spend:${bot.id}`,
					props: {
						bot: bot.id,
						month: spend.month,
						standing: spend.standing,
						mine: own !== undefined,
						person: personOf(
							Option.getOrElse(stillOpen(queries.people), () => []),
							bot.owner,
						),
					},
				}),
			runsOn:
				own !== undefined &&
				Component.child(BotRunsOn, {
					key: `runs-on:${own.id}`,
					props: {
						bot: own.id,
						name: own.name,
						shared: own.shared,
						engine: own.engine,
						toolsOff: own.toolsOff,
						sites: own.sites,
					},
				}),
			effort:
				own !== undefined &&
				Component.child(BotEffort, {
					key: `effort:${own.id}`,
					props: { bot: own.id, effort: own.effort },
				}),
			backups:
				own !== undefined &&
				Component.child(BotBackups, {
					key: `backups:${own.id}`,
					props: { bot: own.id, model: own.model, backups: own.backups },
				}),
			choices:
				mine !== undefined &&
				Component.child(BotChoices, { key: `choices:${mine.bot}`, props: mine }),
			sites:
				own !== undefined &&
				Component.child(BotSites, {
					key: `sites:${own.id}`,
					props: { bot: own.id, sites: own.sites },
				}),
			folders:
				own !== undefined &&
				Component.child(BotFolders, {
					key: `folders:${own.id}`,
					props: { bot: own.id, shared: own.shared, folders: own.machineFolders },
				}),
			skills:
				own !== undefined &&
				Component.child(BotSkills, {
					key: `skills:${own.id}`,
					props: { bot: own.id, name: own.name, has: own.skills },
				}),
			connections:
				mine !== undefined &&
				Component.child(BotConnections, { key: `connections:${mine.bot}`, props: mine }),
			programs:
				own !== undefined &&
				own.engine !== null &&
				Component.child(BotPrograms, {
					key: `programs:${own.id}`,
					props: { bot: own.id, machine: own.engine.machine },
				}),
			secrets:
				mine !== undefined &&
				Component.child(Secrets, {
					key: `secrets:${mine.bot}`,
					props: { of: "bots", id: mine.bot, archived: false },
				}),
			checkIn:
				mine !== undefined &&
				Component.child(CheckIn, { key: `check-in:${mine.bot}`, props: mine }),
			watches:
				mine !== undefined && Component.child(Watches, { key: `watches:${mine.bot}`, props: mine }),
		}
	},
}).make({
	init: () => ({
		mode: IDLE,
		error: null,
		first: NOT_SENT,
		picking: null,
		pickFailed: null,
		find: "",
		held: [],
		leaving: STAYING,
		letGo: KEPT,
		typed: "",
		starter: null,
		unstopped: 0,
		all: false,
		more: false,
	}),
	// a Save closes the edit as it is sent: from then on its words are not being changed
	subscriptions: ($) => {
		const own = Option.getOrElse(stillOpen($.queries.bots), () => []).find(
			(each) => each.id === $.props.id,
		)
		return own === undefined
			? []
			: unsavedGuard(
					`bot-instructions:${own.id}`,
					unsavedOf(latest(own), typedWords(draftOf($.model.mode))),
					$.model.leaving,
					(attempt) => BotMessage.Leaving({ attempt }),
				)
	},
	head: ({ props, queries }) => {
		const bot = [
			...Option.getOrElse(stillOpen(queries.bots), () => []),
			...Option.getOrElse(stillOpen(queries.shared), () => []),
		].find((each) => each.id === props.id)
		return [Head.title(bot === undefined ? "Bot" : bot.name)]
	},
	update: ($, message) => {
		const mode = $.model.mode
		/** an ask goes out: the page moves, and what the last ask said is cleared */
		const asking = (next: Mode) => $.evolve({ mode: next, error: null })
		return BotMessage.match(message, {
			Sent: ({ text, files, request }) => {
				// one chat at a time: the one starting is still the composer's. None from under the
				// question either: the composer keeps the words
				if (mode._tag === "Starting") {
					return $.model
				}
				if (mode._tag === "ConfirmingRetire") {
					return $.evolve({ first: sendEnded(request, "Not sent. Try again.") })
				}
				const picked = files.flatMap(
					(id) => $.model.held.find((held) => held.id === id)?.file ?? [],
				)
				const starting = $.evolve({
					mode: { _tag: "Starting", draft: draftOf(mode) },
					error: null,
					first: { _tag: "Pending", request },
				})
				// files go ahead of the chat, so its first message says where they are
				return picked.length === 0
					? starting.run(StartBotChat.make({ bot: $.props.id, text, main: true }).pipe(started))
					: starting.run(
							HoldForNewChat.make({ text, files: picked }).pipe(
								Command.match({
									onSuccess: (held) => BotMessage.Held({ ...held, error: null }),
									onFailure: (error: string) =>
										BotMessage.Held({ id: null, text, attached: [], error }),
								}),
							),
						)
			},
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			Held: ({ id, text, attached, error }) =>
				id === null
					? // the files did not go ahead: the composer keeps them and the words, and says why
						$.evolve({
							mode: mode._tag === "Starting" ? settled(mode) : mode,
							first: notStarted($.model.first, error),
						})
					: // held until the chat has started, so a start that fails can send them again
						$.run(
							StartBotChat.make({ bot: $.props.id, text, id, attached, main: true }).pipe(started),
						),
			Started: ({ id, error }) => {
				const next = mode._tag === "Starting" ? settled(mode) : mode
				return id === null
					? // no chat was started: what was written stays in the composer, with why
						$.evolve({ mode: next, first: notStarted($.model.first, error) })
					: $.evolve({
							mode: next,
							first:
								$.model.first._tag === "Pending"
									? sendEnded($.model.first.request, null)
									: $.model.first,
							held: [],
						}).run(carry($.model.typed, $.queries.me, id))
			},
			Typed: ({ text }) => $.evolve({ typed: text }),
			// kept for the new chat: let go of here, so they are not in this box again on coming back
			Carried: ({ id }) =>
				$.run(...letGoHere(keptAs($.queries.me, `new-chat:${$.props.id}`).draftKey), openChat(id)),
			// the box that opens takes the caret, every time it opens
			ClickedEdit: ({ instructions }) =>
				$.evolve({ mode: withDraft(mode, instructions), letGo: KEPT }).run(
					HtmlCommand.Focus.make({ ref: InstructionsField }).pipe(Command.asNoop),
				),
			// the box is drawn again (its key names the starter) with the starter's words in it
			PickedStarter: ({ text }) => $.evolve({ starter: text, typed: text }),
			TypedInstructions: ({ value }) => $.evolve({ mode: withDraft(mode, value), letGo: KEPT }),
			RestoredInstructions: ({ text }) => $.evolve({ mode: withDraft(mode, text), letGo: KEPT }),
			// changed and not saved, Discard lets the words go, and Undo brings them back
			CanceledEdit: () => {
				const draft = draftOf(mode)
				const own = Option.getOrElse(stillOpen($.queries.bots), () => []).find(
					(each) => each.id === $.props.id,
				)
				const saved = own === undefined ? undefined : latest(own)
				return $.evolve({
					mode: withDraft(mode, null),
					letGo:
						draft !== null && saved !== undefined && draft !== saved
							? { _tag: "Discarded", text: draft }
							: KEPT,
				})
			},
			// the box opens again with them, and takes the caret
			UndidDiscard: () =>
				$.model.letGo._tag === "Discarded"
					? $.evolve({ mode: withDraft(mode, $.model.letGo.text), letGo: KEPT }).run(
							HtmlCommand.Focus.make({ ref: InstructionsField }).pipe(Command.asNoop),
						)
					: $.model,
			ClickedSave: () => {
				const draft = draftOf(mode)
				return draft === null
					? $.model
					: asking(withDraft(mode, null)).run(
							EditHostedBot.make({
								id: $.props.id,
								edit: { instructions: draft.trim() },
							}).pipe(settledAs((reason) => BotMessage.Settled({ reason }))),
						)
			},
			// one change of model at a time: the picker holds until the last is answered
			PickedModel: ({ value }) =>
				$.model.picking !== null
					? $.model
					: $.evolve({ picking: value, pickFailed: null }).run(
							EditHostedBot.make({
								id: $.props.id,
								edit: { model: value === "" ? null : value },
							}).pipe(settledAs((reason) => BotMessage.ModelSaved({ reason }))),
						),
			ModelSaved: ({ reason }) => $.evolve({ picking: null, pickFailed: reason }),
			TypedFind: ({ value }) => $.evolve({ find: value }),
			ClickedAll: () => $.evolve({ all: true }),
			ClickedOffer: ({ offered }) =>
				asking(mode).run(
					EditHostedBot.make({ id: $.props.id, edit: { offered } }).pipe(
						settledAs((reason) => BotMessage.Settled({ reason })),
					),
				),
			ClickedRetry: () =>
				asking(mode).run(
					RetryHostedBot.make({ id: $.props.id }).pipe(
						settledAs((reason) => BotMessage.Settled({ reason })),
					),
				),
			// while a chat is being started the question waits: it is asked of a page at rest
			// opened at the foot of the page, what it holds is under the fold: its first is brought into view
			ToggledMore: () =>
				$.model.more
					? $.evolve({ more: false })
					: $.evolve({ more: true }).run(
							HtmlCommand.ScrollIntoView.make({ ref: MoreAt, options: { block: "start" } }).pipe(
								Command.asNoop,
							),
						),
			ClickedRetire: () =>
				mode._tag === "Idle" || mode._tag === "Editing"
					? $.evolve({ mode: { _tag: "ConfirmingRetire", draft: draftOf(mode) } })
					: $.model,
			CanceledRetire: () =>
				mode._tag === "ConfirmingRetire" ? $.evolve({ mode: settled(mode) }) : $.model,
			ConfirmedRetire: () =>
				mode._tag === "ConfirmingRetire"
					? asking(settled(mode)).run(
							RetireBot.make({ id: $.props.id }).pipe(
								Command.match({
									onSuccess: ({ unstopped }: { readonly unstopped: number }) =>
										BotMessage.Retired({ unstopped, error: null }),
									onFailure: (error: string) => BotMessage.Retired({ unstopped: 0, error }),
								}),
							),
						)
					: $.model,
			// retired, the page says so in this one's place, once its read has it (RetiredHome)
			Retired: ({ unstopped, error }) =>
				error !== null ? $.evolve({ error }) : $.evolve({ mode: IDLE, unstopped }),
			Settled: ({ reason }) => $.evolve({ error: reason }),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		})
	},
	view: keptDrawn((h, model) => {
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const own = bots.find((each) => each.id === h.props.id)
		// not the reader's own: a teammate's, shared with them, to chat with and not to change
		const theirs = Option.getOrElse(stillOpen(h.queries.shared), () => []).find(
			(each) => each.id === h.props.id,
		)
		const bot = own ?? theirs
		const chats = Option.getOrElse(stillOpen(h.queries.chats), () => [])
		// the person's one conversation with the bot, once they have said something to it; every
		// other chat, and what tasks and watches started, is an earlier conversation, as it was
		const conversation = chats.find((chat) => chat.main === true)
		const earlier = chats.filter((chat) => chat.main !== true)
		// found among the earlier ones, by title: a few more letters narrow it, nothing is asked again
		const finding = model.find.trim().toLowerCase()
		const found =
			finding === ""
				? earlier
				: earlier.filter((chat) => chat.title.toLowerCase().includes(finding))
		// the newest first; the rest one press away, or found by title
		const shown = finding === "" && !model.all ? found.slice(0, EARLIER_FIRST) : found
		if (bot === undefined) {
			// no bot of theirs that is here: retired, deleted, or none they know of
			return (AsyncResult.isSuccess(h.queries.bots) && !AsyncResult.isInitial(h.queries.shared)) ||
				readFailed(h.queries.bots)
				? RetiredHome(h, {
						key: `retired:${h.props.id}`,
						props: { id: h.props.id, unstopped: model.unstopped },
					})
				: Page(
						h,
						{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: "Bot" }] },
						PageColumn(h, { style: part.body }, h.p.attrs(sx(part.hint)).children("Loading…")),
					)
		}
		const ready = bot.state === "ready"
		const teammate = own === undefined
		// a viewer reads the page: what would change the bot is left out, their own bot's too
		const looking = lookingOf(h)
		const mine = !teammate && !looking
		const peopleRead = stillOpen(h.queries.people)
		const members = Option.getOrElse(peopleRead, () => [])
		const teammates = members.map(memberOf)
		const person = personOf(members, bot.owner)
		const draft = draftOf(model.mode)
		const unsaved = unsavedOf(latest(bot), typedWords(draft))
		const models = Option.getOrElse(stillOpen(h.queries.models), () => [])
		const picker = ModelPicker(h, {
			id: "bot-model",
			picked: model.picking ?? bot.model ?? "",
			models,
			disabled: model.picking !== null,
			onPick: (value) => BotMessage.PickedModel({ value }),
		})
		// the model it runs on, said in words under its name: the picked one while a change is under
		// way, else the one set, else the host's first (the usual)
		const choices = modelChoices(models)
		const settled = model.picking ?? bot.model ?? ""
		const running = settled === "" ? choices[0]?.id : settled
		// on its person's own computer, their conversation needs no model, limit or answer of the service's
		const onComputer = bot.engine !== null
		const provider = running === undefined ? null : modelProvider(running)
		// nothing can be said to it until there is one: said above the box, not in the section below
		const nothingToRunOn =
			mine &&
			!onComputer &&
			AsyncResult.isSuccess(h.queries.models) &&
			running === undefined &&
			models.length === 0 &&
			h.p.attrs(sx(part.hint)).children(noModels(h, askAnAdmin(h.queries.me, h.queries.people)))
		const runsOn =
			mine &&
			h.section.attrs({ "aria-label": "What it runs on", ...sx(styles.section) }).children(
				h.h2.attrs(sx(styles.sectionTitle)).children("What it runs on"),
				h.children.runsOn(),
				running !== undefined &&
					AsyncResult.isSuccess(h.queries.models) &&
					h.div.attrs(sx(styles.modelRow)).children(
						// a choice to make: the picker, which names the model it shows; else the model, said
						picker ??
							h.p
								.attrs(sx(styles.modelIs))
								.children(
									h.span.attrs(sx(part.hint)).children("Model"),
									h.span.children(modelLabel(running)),
								),
						h.p
							.attrs(sx(part.hint))
							.children(
								[
									provider === null ? "" : `${provider}. `,
									model.picking !== null
										? "Changing its model…"
										: settled === ""
											? "The usual one."
											: "Picked for this bot.",
								].join(""),
							),
					),
				model.pickFailed !== null && InlineNotice(h, { tone: "danger", text: model.pickFailed }),
				h.children.effort(),
				h.children.backups(),
			)
		const spend = Option.getOrUndefined(stillOpen(h.queries.spend))
		const stopped = !onComputer && spend?.standing._tag === "Reached"
		const spending =
			spend !== undefined &&
			h.section
				.attrs({ "aria-label": "What it costs", ...sx(styles.section) })
				.children(
					h.h2.attrs(sx(styles.sectionTitle)).children("What it costs"),
					h.children.spend(),
					onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.costs),
				)
		// a bot with no conversation yet is a place to say something: what it costs, may do and does on its own waits behind the fold
		// (and nothing spent or limited: a bot that has a limit or a bill shows it)
		const nothingSpent =
			spend === undefined ||
			(spend.standing._tag === "None" &&
				(spend.month === null || (spend.month._tag === "Known" && spend.month.micros === 0)))
		// (and nothing set: a watch, a connection, a pause, an automation it made, or a switch off the
		// usual is seen at once, and one not yet read is not taken for none)
		const watches = Option.getOrUndefined(stillOpen(h.queries.watches))
		const connections = Option.getOrUndefined(stillOpen(h.queries.connections))
		const made = Option.getOrUndefined(stillOpen(h.queries.automations))?.filter(
			(one) => one.madeByBot === bot.id,
		)
		const nothingSet =
			watches !== undefined &&
			watches.length === 0 &&
			connections !== undefined &&
			connections.every((each) => each.owner !== bot.id || each.state === "disconnected") &&
			made !== undefined &&
			made.length === 0 &&
			!bot.paused &&
			bot.mayWrite &&
			!onComputer &&
			!bot.mayManage &&
			!bot.pictures &&
			bot.effort === null &&
			[bot.toolsOff, bot.sites, bot.machineFolders, bot.skills, bot.backups].every(
				(set) => set.length === 0,
			)
		const beginning =
			conversation === undefined &&
			nothingSpent &&
			nothingSet &&
			notRead(h, h.queries.chats) === null
		const mayDo =
			mine &&
			h.section
				.attrs({ "aria-label": "What it may do", ...sx(styles.section) })
				.children(
					h.h2.attrs(sx(styles.sectionTitle)).children("What it may do"),
					h.children.choices(),
					h.children.sites(),
				)
		const mayUse =
			mine &&
			h.section.attrs({ "aria-label": "What it may use", ...sx(styles.section) }).children(
				h.h2.attrs(sx(styles.sectionTitle)).children("What it may use"),
				onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.apps),
				h.children.connections(),
				h.children.secrets(),
				// beside its apps, so there is one place to look: these are of its person's own computer
				h.children.folders(),
				onComputer
					? h.children.programs()
					: h.section
							.attrs({ "aria-label": "Programs on your computer" })
							.children(
								h.h3.attrs(sx(styles.partTitle)).children("Programs on your computer"),
								h.p
									.attrs(sx(part.hint))
									.children(
										bot.shared
											? "Only a bot that runs on your computer can use a program there, and a shared one runs on the agent service."
											: "Only a bot that runs on your computer can use a program there. Where it runs is under What it runs on.",
									),
							),
			)
		const knows =
			mine &&
			h.section
				.attrs({ "aria-label": "What it knows how to do", ...sx(styles.section) })
				.children(
					h.h2.attrs(sx(styles.sectionTitle)).children("What it knows how to do"),
					onComputer && h.p.attrs(sx(part.hint)).children(NOT_THERE.skills),
					h.children.skills(),
				)
		const sharing =
			mine &&
			h.section
				.attrs({ "aria-label": "Sharing", ...sx(styles.section) })
				.children(
					h.h2.attrs(sx(styles.sectionTitle)).children("Who can chat with it"),
					h.children.sharing(),
					h.p
						.attrs(sx(part.hint))
						.children(
							`Each chats with ${bot.name} in chats of their own. ${TEAMMATE_TRUST} They can read what it was told, and change that, its name and its look. Its watches, automations and memory stay yours. Any member can still name ${bot.name} in a message or give it an issue: it then works for you.`,
						),
				)
		// what it is at, or waits for its person in: the same conversations its face speaks for
		const atNow = speakingOf(chats).flatMap((chat) => {
			const life = chatLifeOf(chat)
			return life._tag === "Waiting" || life._tag === "Working" ? [{ chat, life }] : []
		})
		const now =
			atNow.length > 0 &&
			h.section
				.attrs({ "aria-label": "Now", ...sx(styles.now) })
				.children(
					h.ul
						.attrs(sx(part.list))
						.children(
							atNow
								.toSorted(
									(one, other) =>
										Number(other.life._tag === "Waiting") - Number(one.life._tag === "Waiting"),
								)
								.map(({ chat, life }) =>
									h.li
										.key(chat.id)
										.children(
											h.a
												.attrs({ href: botChatHref(chat.id), ...sx(part.row, chatRow.row) })
												.children(
													h.span
														.attrs(sx(part.label, chatRow.title))
														.children(chat.main === true ? "Your conversation" : chat.title),
													h.span
														.attrs(
															sx(part.hint, chatRow.end, life._tag === "Waiting" && styles.waits),
														)
														.children(
															[chatWord(life), ago(chat.updatedAt, nowOf(h))]
																.filter((each) => each !== "")
																.join(" · "),
														),
												),
										),
								),
						),
				)
		const onItsOwn =
			mine &&
			h.section.attrs({ "aria-label": "On its own", ...sx(styles.section) }).children(
				h.h2.attrs(sx(styles.sectionTitle)).children("On its own"),
				h.children.checkIn(),
				// the automations it made from its chat, each to its page, where its person turns it on
				made !== undefined &&
					made.length > 0 &&
					h.ul
						.attrs({ "aria-label": "Automations it made", ...sx(styles.list) })
						.children(
							made.map((one) =>
								h.li
									.key(one.id)
									.children(
										h.a
											.attrs({ href: automationHref(one.id), ...sx(styles.madeLink) })
											.children(
												h.span.attrs(sx(styles.madeTitle)).children(one.title),
												h.span.attrs(sx(styles.madeState)).children(one.on ? "On" : "Off"),
											),
									),
							),
						),
				h.section
					.attrs({ "aria-label": "Watches" })
					.children(h.h3.attrs(sx(styles.partTitle)).children("Watches"), h.children.watches()),
			)
		return Page(
			h,
			{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: bot.name }] },
			// what it did is its person's to read: a teammate's page has no second tab
			!teammate && BotTabs(h, bot.id, "overview"),
			PageColumn(
				h,
				{ style: part.body },
				h.div.attrs(sx(styles.head)).children(
					BotFace(h, {
						bot,
						size: "lg",
						doing: botDoing(bot, chats),
						now: nowOf(h),
						style: styles.avatar,
					}),
					h.div.attrs(sx(styles.words)).children(
						h.h1.attrs(sx(styles.title)).children(bot.name),
						h.span
							.attrs(sx(part.hint))
							.children(teammate ? `${person}'s · ${standingOf(bot)}` : standingOf(bot)),
						// one place says what answers its person: the service's model, or their own computer's tool
						!teammate &&
							(bot.engine !== null
								? h.span
										.attrs(sx(part.hint))
										.children(`Runs on your computer, with ${bot.engine.name}`)
								: running !== undefined &&
									h.span.attrs(sx(part.hint)).children(`Model: ${modelLabel(running)}`)),
					),
					!looking && Look(h, { key: `look:${bot.id}`, props: { bot } }),
					mine && Duplicate(h, { key: `duplicate:${bot.id}`, props: { bot: bot.id } }),
					mine &&
						Button(h, { size: "sm", emphasis: "outline" })
							.on("click", BotMessage.ClickedRetire())
							.children("Retire"),
				),
				// who can chat with it, said before the fold it is changed under
				mine &&
					h.p
						.attrs(sx(part.hint))
						.children(
							usedByWords(bot.name, sharingOf(bot), Option.isNone(peopleRead) ? null : teammates),
						),
				// what the bot is for, as its person wrote it
				(teammate || looking) &&
					bot.purpose !== "" &&
					h.p.attrs(sx(part.hint)).children(bot.purpose),
				// whose it is and what a teammate can do with it, before anything they might try
				teammate &&
					InlineNotice(h, {
						tone: "info",
						text: `${person} shares ${bot.name} with you. ${TEAMMATE_TRUST} Whoever it is shared with may name it and change what it is told; its watches, automations and memory are ${person}'s.`,
					}),
				bot.state === "failed" &&
					teammate &&
					InlineNotice(h, {
						tone: "danger",
						text: `${bot.name} isn't working right now. ${person}, its person, needs to look at it.`,
					}),
				bot.state === "failed" &&
					!teammate &&
					InlineNotice(h, {
						tone: "danger",
						text: bot.failure ?? "The agent service couldn't make this bot.",
						...(mine
							? {
									action: Button(h, { size: "sm" })
										.on("click", BotMessage.ClickedRetry())
										.children("Try again"),
								}
							: {}),
					}),
				// its host forgot it, and kira made it there again: said for a week, to its person, once made
				!teammate &&
					bot.state === "ready" &&
					bot.remadeAt !== null &&
					(nowOf(h) ?? 0) - bot.remadeAt < REMADE_SAID_FOR &&
					InlineNotice(h, { tone: "info", text: remadeWords(bot.remadeAt, nowOf(h)) }),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				!onComputer &&
					AsyncResult.isFailure(h.queries.models) &&
					InlineNotice(h, { tone: "warning", text: HOST_UNREACHABLE_BOTS }),
				nothingToRunOn,
				now,
				// stopped at its monthly limit, that is first: nothing else here goes until it is raised
				stopped && spending,
				// the person's conversation with this bot goes on where it is; a first message makes it
				conversation !== undefined
					? h.div.attrs(sx(styles.opening)).children(
							h.p
								.attrs(sx(part.hint))
								.children(
									`Your conversation with ${bot.name} goes on from message to message, and its files stay.`,
								),
							ButtonLink(h, botChatHref(conversation.id), {
								size: "sm",
								tone: "primary",
							}).children("Open your conversation"),
						)
					: h.div.attrs(sx(styles.composer)).children(
							// a bot with no conversation yet speaks first, and offers what to begin with
							!looking &&
								bot.state !== "failed" &&
								!bot.paused &&
								h.p
									.attrs(sx(part.hint))
									.children(
										`${bot.name}: What should I help you with? Tell me, or start from one of these.`,
									),
							!looking &&
								bot.state !== "failed" &&
								!bot.paused &&
								h.div
									.attrs({ role: "group", "aria-label": "Ways to begin", ...sx(styles.starters) })
									.children(
										STARTERS.map(({ label, text }) =>
											Button(h, { size: "sm", emphasis: "outline" })
												.key(label)
												.on("click", BotMessage.PickedStarter({ text }))
												.children(label),
										),
									),
							Composer(h, {
								// a starter chosen draws the box again, beginning from its words
								key:
									model.starter === null
										? `new-chat:${bot.id}`
										: `new-chat:${bot.id}:${model.starter}`,
								props: {
									...(model.starter === null ? {} : { initialDraft: model.starter }),
									label: `Message ${bot.name}`,
									agentId: `bot-new-chat:${bot.id}`,
									...keptAs(h.queries.me, `new-chat:${bot.id}`),
									placeholder: `Say something to ${bot.name} to start your conversation…`,
									busy: model.mode._tag === "Starting",
									running: false,
									disabledReason:
										lookingWords(looking) ??
										(bot.state === "failed"
											? "This bot couldn't be made yet."
											: bot.paused
												? teammate
													? `This bot is paused. ${person} can resume it.`
													: "This bot is paused. Resume it below, under What it may do."
												: null),
									// arriving (the sidebar's "+" too), the caret is in the box: what is typed is asked
									autoFocus: bot.state === "failed" || bot.paused ? false : "fine",
									// it has no skills there to be asked for
									commands: onComputer ? [] : skillCommands(h.queries.skills, bot.skills),
									hints: false,
									// files picked, pasted or dropped go ahead of the chat, for the bot to read
									attachments: !onComputer,
									// a mic, where the browser can hear: what is said is written into the box
									dictation: true,
									// what was written stays until the chat has started: a start that failed can be sent again
									outcome: sendOutcome(model.first),
								},
								onEmit: (event) =>
									event._tag === "Drafted"
										? BotMessage.Typed({ text: event.text })
										: event._tag === "Sent"
											? BotMessage.Sent({
													text: event.text,
													files: (event.files ?? []).map((file) => file.id),
													// the composer names every send
													request: event.request ?? "",
												})
											: event._tag === "Attached"
												? BotMessage.Attached({
														ids: (event.files ?? []).map((file) => file.id),
														added: event.added ?? [],
													})
												: undefined,
							}),
							onComputer && !looking && h.p.attrs(sx(part.hint)).children(NOT_THERE.files),
							!ready &&
								bot.state === "making" &&
								h.p
									.attrs(sx(part.hint))
									.children("It's still being made: a chat started now begins once it's ready."),
						),
				h.section.attrs({ "aria-label": "Instructions", ...sx(styles.section) }).children(
					h.h2.attrs({ id: TOLD_AT, ...sx(styles.sectionTitle) }).children("What it should do"),
					// typed and not saved: kept for a reload, and asked about before leaving
					UnsavedText(h, {
						key: `unsaved:instructions:${bot.id}`,
						props: {
							draftKey: unsavedKey(h.queries.me, `bot-instructions:${bot.id}`),
							saved: latest(bot),
							typed: draft,
							leaving: model.leaving,
						},
						onEmit: {
							Restored: ({ text }) => BotMessage.RestoredInstructions({ text }),
							KeptEditing: () => BotMessage.KeptEditing(),
							Left: () => BotMessage.Left(),
						},
					}),
					draft === null
						? [
								h.p
									.attrs(sx(styles.told))
									.children(
										bot.instructions === ""
											? "Nothing yet: it helps however you ask."
											: bot.instructions,
									),
								// Change opens the box in the row its Save stands in, Save where Change was
								!looking &&
									submitRow(h, {
										submit: Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", BotMessage.ClickedEdit({ instructions: latest(bot) }))
											.children("Change"),
										unsaved: CLEAN,
										letGo: model.letGo,
										discard: null,
										undo: BotMessage.UndidDiscard(),
										style: styles.below,
									}),
							]
						: [
								FormField(h, { id: "bot-instructions", label: "Instructions" }, (attrs) =>
									Textarea(h, { size: "sm" })
										.ref(InstructionsField)
										.attrs({ ...attrs, rows: "6", maxLength: String(BOT_INSTRUCTIONS_MOST) })
										.value(draft)
										.on("input", ({ value }) => BotMessage.TypedInstructions({ value })),
								),
								submitRow(h, {
									submit: Button(h, { size: "sm" })
										.on("click", BotMessage.ClickedSave())
										.children("Save"),
									unsaved,
									letGo: model.letGo,
									// its Cancel lets the words go, said Discard once they changed
									discard: null,
									undo: BotMessage.UndidDiscard(),
									after: Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", BotMessage.CanceledEdit())
										.children(unsaved._tag === "Dirty" ? "Discard" : "Cancel"),
									style: styles.below,
								}),
							],
					Versions(h, {
						key: `versions:${bot.id}`,
						props: {
							bot: bot.id,
							name: bot.name,
							instructions: bot.instructions,
							shared: bot.shared,
						},
					}),
				),
				// what it is for, and a draft of what it should do that waits for Publish: a shared bot's
				bot.shared &&
					!looking &&
					Publish(h, {
						key: `publish:${bot.id}`,
						props: { bot: bot.id, name: bot.name, purpose: bot.purpose, draft: bot.draft },
					}),
				// what it does by itself and has made and said, then what its person sets
				!beginning && onItsOwn,
				!beginning &&
					KeptFiles(h, {
						key: `kept:${bot.id}`,
						props: {
							bot: bot.id,
							moved: Math.max(0, ...chats.map((each) => each.updatedAt)),
							section: true,
						},
					}),
				// none yet, once the read says so: nothing to list, and the page is shorter by its heading
				(earlier.length > 0 || notRead(h, h.queries.chats) !== null) &&
					h.section
						.attrs({ "aria-label": "Earlier conversations", ...sx(styles.section) })
						.children(
							h.h2.attrs(sx(styles.sectionTitle)).children("Earlier conversations"),
							// what it has used in all of them, as its host counts it when a turn ends
							usedIn(chats) > 0 &&
								h.p
									.attrs({
										role: "note",
										"aria-label": `What ${bot.name} has used`,
										...sx(part.hint),
									})
									.children(usedWords(chats)),
							// more than the sidebar lists: a field to find one by its title
							earlier.length > SESSIONS_SHOWN &&
								h.div.attrs(sx(styles.find)).children(
									Input(h, { size: "sm" })
										.attrs({
											type: "search",
											"aria-label": `Find a chat with ${bot.name}`,
											placeholder: "Find a chat by its title…",
											autocomplete: "off",
										})
										.value(model.find)
										.on("input", ({ value }) => BotMessage.TypedFind({ value }))
										.on("keydown", ({ key }) =>
											key === "Escape" ? BotMessage.TypedFind({ value: "" }) : undefined,
										),
								),
							// "No chats yet" only once the read says so: while it is being read, that is not known
							notRead(h, h.queries.chats) ??
								(earlier.length === 0
									? h.p.attrs(sx(part.hint)).children(`No earlier conversations with ${bot.name}.`)
									: found.length === 0
										? h.p
												.attrs(sx(part.empty))
												.children(
													`None of ${bot.name}'s earlier conversations has "${model.find.trim()}" in its title.`,
												)
										: h.ul.attrs(sx(part.list)).children(
												shown.map((chat) =>
													h.li.key(chat.id).children(
														h.a
															.attrs({
																href: botChatHref(chat.id),
																// what it used is said on the chat's own page; here, on hover
																title:
																	chat.tokens > 0
																		? `${formatTokenCount(chat.tokens)} tokens`
																		: undefined,
																...sx(part.row, chatRow.row),
															})
															.children(
																h.span.attrs(sx(part.label, chatRow.title)).children(chat.title),
																// how it stands and when it last moved: the newest is first
																h.span.attrs(sx(part.hint, chatRow.end)).children(
																	[
																		// a connected app's conversation, which its person never began
																		chat.askedBy ? `from ${chat.askedBy}` : null,
																		chatState(chat),
																		ago(chat.updatedAt, nowOf(h)),
																	]
																		.filter((each) => each !== null && each !== "")
																		.join(" · "),
																),
															),
													),
												),
											)),
							shown.length < found.length &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", BotMessage.ClickedAll())
									.children(`Show all ${found.length}`),
						),
				!beginning && sharing,
				!beginning && runsOn,
				!beginning && mayDo,
				!beginning && mayUse,
				!beginning && knows,
				!stopped && !beginning && spending,
				// what is looked at now and then, folded: a bot's page is short until it is asked for more
				!(teammate && looking) &&
					h.div.attrs(sx(styles.more)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-expanded": model.more ? "true" : "false" })
							.on("click", BotMessage.ToggledMore())
							.children(
								teammate
									? `More about ${bot.name}: voice, your chat app`
									: looking
										? `More about ${bot.name}: memory, a file of it`
										: beginning
											? `More about ${bot.name}: who can chat with it, what it may do, watches and more`
											: `More about ${bot.name}: voice, memory, chat app, a copy of it`,
							),
						// each only once asked for: the page is short until then
						model.more && [
							h.div.ref(MoreAt),
							beginning && onItsOwn,
							beginning && sharing,
							beginning && runsOn,
							beginning && mayDo,
							beginning && mayUse,
							beginning && knows,
							beginning && !stopped && spending,
							!looking &&
								VoiceSettings(h, {
									key: `voice:${bot.id}`,
									props: { bot: bot.id, name: bot.name },
								}),
							mine &&
								h.section.attrs({ "aria-label": "Template", ...sx(styles.section) }).children(
									h.h2.attrs(sx(styles.sectionTitle)).children("As a template"),
									h.div.attrs(sx(settings.card, settings.afterHeading)).children(
										row(
											h,
											"Offer as a template",
											h.span
												.attrs(sx(settings.hint, settings.hintWrap))
												.children(
													bot.offered
														? `Teammates can make a copy of ${bot.name}: its name, instructions, tasks and watches. Not its memory, its chats, or what it is connected to.`
														: `Offer ${bot.name} to teammates as a template: a copy gets its name, instructions, tasks and watches. Not its memory, its chats, or what it is connected to.`,
												),
											Switch(h, {
												key: "offered",
												checked: bot.offered,
												ariaLabel: "Offer as a template",
												onToggle: (offered) => BotMessage.ClickedOffer({ offered }),
											}),
										),
									),
								),
							!teammate &&
								h.section.attrs({ "aria-label": "File", ...sx(styles.section) }).children(
									h.h2.attrs(sx(styles.sectionTitle)).children("As a file"),
									SaveFile(h, {
										key: `file:${bot.id}`,
										props: { of: { _tag: "Bot", id: bot.id }, name: bot.name },
									}),
								),
							!teammate &&
								h.section.attrs({ "aria-label": "Memory", ...sx(styles.section) }).children(
									h.h2.attrs(sx(styles.sectionTitle)).children("What it remembers"),
									mine &&
										Learning(h, {
											key: `learning:${bot.id}`,
											props: { bot: bot.id, name: bot.name },
										}),
									Memory(h, {
										key: `memory:${bot.id}`,
										props: { bot: bot.id, name: bot.name, shared: bot.shared },
									}),
								),
							// a member's own private conversation in the team's chat app: theirs, owner or teammate
							!looking &&
								h.section.attrs({ "aria-label": "Chat app", ...sx(styles.section) }).children(
									h.h2.attrs(sx(styles.sectionTitle)).children("In your team's chat app"),
									ChatApp(h, {
										key: `chat-app:${bot.id}`,
										props: {
											where: `/api/bots/${encodeURIComponent(bot.id)}`,
											name: bot.name,
											kind: "bot",
										},
									}),
								),
						],
					),
				ConfirmDialog(h, {
					key: "retire-bot",
					open: model.mode._tag === "ConfirmingRetire",
					title: `Retire ${bot.name}?`,
					description:
						bot.engine === null
							? RETIRE_MEANS
							: `${RETIRE_MEANS} What it made on your machine stays in its folder there until you delete it: the Machines page says where it is.`,
					confirmLabel: "Retire",
					onCancel: BotMessage.CanceledRetire(),
					onConfirm: BotMessage.ConfirmedRetire(),
				}),
			),
		)
	}),
})

/** A bot's page, with where the words written after Send are kept for the new chat: this tab's session storage. */
export const BotHome = BotHomeShown.pipe(Component.provide(keptDraftLayer))
