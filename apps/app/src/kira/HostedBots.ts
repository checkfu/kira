import { SentFiles } from "@kira/board/SentWith"
import { Api, BotTemplateWhole, HostedBotCopied } from "@kira/board/Api"
import { BotTask } from "@kira/board/BotTasks"
import { BotWatch, WatchKind } from "@kira/board/BotWatches"
import { RunsIn } from "@kira/board/ConversationRuns"
import { BotChat, BotChatField, HostedBot } from "@kira/board/HostedBots"
import { Value } from "@kira/board/Sql"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { hookAddress } from "./Automations.ts"
import { Failure, KiraClient, together, held, refreshed, withClient } from "./Client.ts"
import { BotNames, Bots } from "./Workspace.ts"

// Bots that live in Kira: each a bot of its person's, made on the agents' host, that they chat
// with. What the host says in a chat streams from the server (see BotChat.ts); these are the
// board's records of them.

/** The caller's own bots that live in Kira, newest first. */
export class HostedBots extends UiRpc.QueryService<HostedBots>()("kira/HostedBots", {
	group: Api,
	client: KiraClient,
	tag: "HostedBots",
	staleTime: "10 seconds",
}) {}

/**
 * Changes one of a person's choices about a bot they made here: paused, may write, trusted. The
 * same command as for any bot of theirs, and it reads the made bots again too: their page says
 * how the bot stands (Paused), and so do its chats.
 */
export class SetHostedBot extends UiRpc.CommandService<SetHostedBot>()("kira/SetHostedBot", {
	group: Api,
	client: KiraClient,
	tag: "BotSet",
	invalidates: () => [Bots, BotNames, ...MADE_BOTS],
}) {}

/** The bots teammates share with the caller, newest first: theirs to chat with, not to change. */
export class HostedBotsShared extends UiRpc.QueryService<HostedBotsShared>()(
	"kira/HostedBotsShared",
	{
		group: Api,
		client: KiraClient,
		tag: "HostedBotsShared",
		staleTime: "10 seconds",
	},
) {}

/** One bot's chats with the caller, newest first. */
export class BotChats extends UiRpc.QueryService<BotChats>()("kira/BotChats", {
	group: Api,
	client: KiraClient,
	tag: "BotChats",
	staleTime: "10 seconds",
}) {}

/**
 * What a change to a made bot reads again: the bots as their person sees them and as a teammate
 * does. The page of a shared bot reads it through the second, so a command that left it out
 * changed the bot for everyone and showed it to a teammate only after a reload.
 */
const MADE_BOTS = [HostedBots, HostedBotsShared] as const

/** All the caller's chats, with every bot of theirs, newest first. */
export class BotChatsMine extends UiRpc.QueryService<BotChatsMine>()("kira/BotChatsMine", {
	group: Api,
	client: KiraClient,
	tag: "BotChatsMine",
	staleTime: "10 seconds",
}) {}

/** The caller has this conversation open: where they last was moves to it, at the server's now. */
export class ConversationOpened extends UiRpc.CommandService<ConversationOpened>()(
	"kira/ConversationOpened",
	{
		group: Api,
		client: KiraClient,
		tag: "ConversationOpened",
		invalidates: () => [ConversationsOpenedOf],
	},
) {}

/** Where the caller last was, conversation by conversation: a chat or a group they opened or wrote in. */
export class ConversationsOpenedOf extends UiRpc.QueryService<ConversationsOpenedOf>()(
	"kira/ConversationsOpened",
	{
		group: Api,
		client: KiraClient,
		tag: "ConversationsOpened",
		staleTime: "10 seconds",
	},
) {}

/** One chat, the caller's own. */
export class BotChatGet extends UiRpc.QueryService<BotChatGet>()("kira/BotChatGet", {
	group: Api,
	client: KiraClient,
	tag: "BotChatGet",
	staleTime: "5 seconds",
}) {}

/** What each turn of a chat cost, as the agent service priced it. */
export class BotChatCosts extends UiRpc.QueryService<BotChatCosts>()("kira/BotChatCosts", {
	group: Api,
	client: KiraClient,
	tag: "BotChatCosts",
	staleTime: "5 seconds",
}) {}

/** What a bot cost this month, how it stands to its monthly limit, and what its tasks cost a run. */
export class BotSpend extends UiRpc.QueryService<BotSpend>()("kira/BotSpend", {
	group: Api,
	client: KiraClient,
	tag: "BotSpend",
	staleTime: "5 seconds",
}) {}

/** What a chat's bot handed to other bots of its person's, as cards. */
export class BotChatHandoffs extends UiRpc.QueryService<BotChatHandoffs>()("kira/BotChatHandoffs", {
	group: Api,
	client: KiraClient,
	tag: "BotChatHandoffs",
	staleTime: "5 seconds",
}) {}

/** Makes a bot of the caller's: its id made here, the host told by the server. */
export class MakeHostedBot extends AppCommand.Service<MakeHostedBot>()("kira/MakeHostedBot", {
	args: {
		name: Schema.String,
		emoji: Schema.String,
		instructions: Schema.String,
		model: Schema.NullOr(Schema.String),
		/** off: it only reads and posts messages; left out, it may change things */
		mayWrite: Schema.optional(Schema.Boolean),
	},
	success: HostedBot,
	error: Failure,
	invalidates: () => [...MADE_BOTS, Bots, BotNames],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ name, emoji, instructions, model, mayWrite }) =>
					UiRpc.wrap(
						Effect.flatMap(newId("agent"), (id) =>
							client.HostedBotMake({
								bot: {
									id,
									name,
									emoji,
									instructions,
									model,
									...(mayWrite === undefined ? {} : { mayWrite }),
								},
							}),
						),
					),
		),
	)
}

/**
 * The bot of the caller's own to open when they have none: the first they have, else Kira, made
 * for them the first time only. The server refuses it where there is no host, as it refuses a bot
 * made there.
 */
export class EnsureDefaultHostedBot extends AppCommand.Service<EnsureDefaultHostedBot>()(
	"kira/EnsureDefaultHostedBot",
	{
		args: {},
		success: HostedBot,
		error: Failure,
		invalidates: () => [...MADE_BOTS, Bots, BotNames],
	},
) {
	static readonly layer = this.toLayer(
		withClient((client) => () => UiRpc.wrap(client.HostedBotEnsureDefault())),
	)
}

/** The bots teammates offer as templates, each with what a copy starts with. */
export class BotTemplates extends UiRpc.QueryService<BotTemplates>()("kira/BotTemplates", {
	group: Api,
	client: KiraClient,
	tag: "BotTemplates",
	staleTime: "1 minute",
}) {}

/**
 * Makes a bot of the caller's own from a teammate's template: its name, mark, instructions and
 * model, then its tasks (in the caller's time zone) and its watches. Nothing else of the
 * template comes with it.
 */
export class CopyBotTemplate extends AppCommand.Service<CopyBotTemplate>()("kira/CopyBotTemplate", {
	args: { template: BotTemplateWhole },
	success: HostedBotCopied,
	error: Failure,
	invalidates: () => [...MADE_BOTS, Bots, BotNames],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ template }) =>
					UiRpc.wrap(
						Effect.gen(function* () {
							// one call: the bot, its tasks (in this person's time zone) and its watches are made
							// all together or not at all, and what did not come with it is named in the answer
							return yield* client.HostedBotCopy({
								from: template.id,
								id: yield* newId("agent"),
								zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
							})
						}),
					),
		),
	)
}

/** Changes a bot's name, mark, instructions or model. */
export class EditHostedBot extends UiRpc.CommandService<EditHostedBot>()("kira/EditHostedBot", {
	group: Api,
	client: KiraClient,
	tag: "HostedBotEdit",
	invalidates: () => [...MADE_BOTS, Bots, BotNames, BotSpend],
}) {}

/**
 * The bots no longer here, retired or deleted, whose conversations the caller can read, and the
 * retired ones of their own they can bring back: the last to go first.
 */
export class HostedBotsRetired extends UiRpc.QueryService<HostedBotsRetired>()(
	"kira/HostedBotsRetired",
	{
		group: Api,
		client: KiraClient,
		tag: "HostedBotsRetired",
		staleTime: "10 seconds",
	},
) {}

/** Brings a retired bot of the caller's back as it was. */
export class RestoreHostedBot extends UiRpc.CommandService<RestoreHostedBot>()(
	"kira/RestoreHostedBot",
	{
		group: Api,
		client: KiraClient,
		tag: "HostedBotRestore",
		invalidates: () => [...MADE_BOTS, HostedBotsRetired, Bots, BotNames, BotChats, BotChatsMine],
	},
) {}

/** Deletes a retired bot of the caller's for good: nothing undoes it. */
export class DeleteHostedBot extends UiRpc.CommandService<DeleteHostedBot>()(
	"kira/DeleteHostedBot",
	{
		group: Api,
		client: KiraClient,
		tag: "HostedBotDelete",
		invalidates: () => [HostedBotsRetired, Bots, BotNames],
	},
) {}

/** Asks the host again for a bot it refused to make. */
export class RetryHostedBot extends UiRpc.CommandService<RetryHostedBot>()("kira/RetryHostedBot", {
	group: Api,
	client: KiraClient,
	tag: "HostedBotRetry",
	invalidates: () => [...MADE_BOTS],
}) {}

/** Starts a chat with a bot: its id made here, its run started by the server. */
export class StartBotChat extends AppCommand.Service<StartBotChat>()("kira/StartBotChat", {
	/** `id` when the chat's id is already made: files were sent ahead of it under that id */
	args: {
		bot: Schema.String,
		text: Schema.String,
		id: Schema.optional(Schema.String),
		/** the person's one conversation with the bot, not a chat of its own */
		main: Schema.optional(Schema.Boolean),
		/** the files sent ahead of it */
		attached: Schema.optional(SentFiles),
	},
	success: BotChat,
	error: Failure,
	invalidates: () => [BotChats, BotChatsMine],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ bot, text, id: made, main, attached = [] }) =>
					UiRpc.wrap(
						Effect.flatMap(made === undefined ? newId("chat") : Effect.succeed(made), (id) =>
							client.BotChatStart({
								chat: {
									id,
									bot,
									text,
									zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
									...(main === true ? { main } : {}),
									...(attached.length === 0 ? {} : { attached }),
								},
							}),
						),
					),
		),
	)
}

/** Renames one of the caller's chats with a bot, or puts it away or back: put away, it leaves their lists. */
export class EditBotChat extends AppCommand.Service<EditBotChat>()("kira/EditBotChat", {
	args: { id: Schema.String, field: BotChatField, was: Value, to: Value },
	success: BotChat,
	error: Failure,
	invalidates: ({ id }) => [BotChats, BotChatsMine, BotChatGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.BotChatEdit({ id, field, was, to, key }))),
		),
	)
}

/** The bots the caller muted: their answers go to no inbox, and their rows show nothing unread. */
export class BotsMuted extends UiRpc.QueryService<BotsMuted>()("kira/BotsMuted", {
	group: Api,
	client: KiraClient,
	tag: "BotsMuted",
	staleTime: "30 seconds",
}) {}

/** Mutes a bot for the caller, or stops. */
export class MuteBot extends UiRpc.CommandService<MuteBot>()("kira/MuteBot", {
	group: Api,
	client: KiraClient,
	tag: "BotMute",
	invalidates: () => [BotsMuted],
}) {}

/** The caller has a chat open, with the answer of `at` in it. */
export class SeeBotChat extends UiRpc.CommandService<SeeBotChat>()("kira/SeeBotChat", {
	group: Api,
	client: KiraClient,
	tag: "BotChatSeen",
	invalidates: () => [BotChatsMine],
}) {}

/** Asks the host again to start a chat it refused. */
export class RetryBotChat extends UiRpc.CommandService<RetryBotChat>()("kira/RetryBotChat", {
	group: Api,
	client: KiraClient,
	tag: "BotChatRetry",
	invalidates: () => [BotChats, BotChatsMine, BotChatGet],
}) {}

/** What one of the caller's bots does on its own, on a schedule. */
export class BotTasks extends UiRpc.QueryService<BotTasks>()("kira/BotTasks", {
	group: Api,
	client: KiraClient,
	tag: "BotTasks",
	staleTime: "30 seconds",
}) {}

/** Sets one of the caller's bots a task: its id made here. */
export class AddBotTask extends AppCommand.Service<AddBotTask>()("kira/AddBotTask", {
	args: {
		bot: Schema.String,
		prompt: Schema.String,
		cron: Schema.String,
		timezone: Schema.String,
		runsIn: Schema.optional(RunsIn),
		once: Schema.optional(Schema.Int),
		catchUp: Schema.optional(Schema.Boolean),
	},
	success: BotTask,
	error: Failure,
	invalidates: () => [BotTasks],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ bot, prompt, cron, timezone, runsIn, once, catchUp }) =>
					UiRpc.wrap(
						Effect.flatMap(newId("task"), (id) =>
							client.BotTaskAdd({
								task: {
									id,
									bot,
									prompt,
									cron,
									timezone,
									...(runsIn === undefined ? {} : { runsIn }),
									...(once === undefined ? {} : { once }),
									...(catchUp === undefined ? {} : { catchUp }),
								},
							}),
						),
					),
		),
	)
}

/** Changes a task, or pauses it. */
export class EditBotTask extends UiRpc.CommandService<EditBotTask>()("kira/EditBotTask", {
	group: Api,
	client: KiraClient,
	tag: "BotTaskEdit",
	invalidates: () => [BotTasks],
}) {}

/** Runs a task now: its chat starts, and the answer comes to the inbox. */
export class RunBotTask extends UiRpc.CommandService<RunBotTask>()("kira/RunBotTask", {
	group: Api,
	client: KiraClient,
	tag: "BotTaskRun",
	invalidates: () => [BotTasks, BotTaskRuns, BotChats, BotChatsMine],
}) {}

/** The latest times a task ran, newest first. */
export class BotTaskRuns extends UiRpc.QueryService<BotTaskRuns>()("kira/BotTaskRuns", {
	group: Api,
	client: KiraClient,
	tag: "BotTaskRuns",
	staleTime: "30 seconds",
}) {}

/** What one of the caller's bots does when a message in a channel says something. */
export class BotWatches extends UiRpc.QueryService<BotWatches>()("kira/BotWatches", {
	group: Api,
	client: KiraClient,
	tag: "BotWatches",
	staleTime: "30 seconds",
}) {}

/** Sets one of the caller's bots to start a chat when a message says a phrase: its id made here. */
export class AddBotWatch extends AppCommand.Service<AddBotWatch>()("kira/AddBotWatch", {
	args: {
		bot: Schema.String,
		prompt: Schema.String,
		phrase: Schema.optional(Schema.String),
		runsIn: Schema.optional(RunsIn),
		kind: Schema.optional(WatchKind),
		event: Schema.optional(Schema.String),
		filters: Schema.optional(Schema.Array(Schema.String)),
	},
	success: BotWatch,
	error: Failure,
	invalidates: () => [BotWatches],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ bot, prompt, phrase, runsIn, kind, event, filters }) =>
					UiRpc.wrap(
						Effect.flatMap(newId("watch"), (id) =>
							client.BotWatchAdd({
								watch: {
									id,
									bot,
									prompt,
									...(phrase === undefined ? {} : { phrase }),
									...(runsIn === undefined ? {} : { runsIn }),
									...(kind === undefined ? {} : { kind }),
									...(event === undefined ? {} : { event }),
									...(filters === undefined ? {} : { filters }),
								},
							}),
						),
					),
		),
	)
}

/** Pauses a watch, or turns it back on. */
export class PauseBotWatch extends UiRpc.CommandService<PauseBotWatch>()("kira/PauseBotWatch", {
	group: Api,
	client: KiraClient,
	tag: "BotWatchPause",
	invalidates: () => [BotWatches],
}) {}

/**
 * Makes the address of a webhook watch anew, and answers it whole, to be shown once: on the public
 * door where the app knows it (`door`), else the app's own.
 */
export class MakeWatchAddress extends AppCommand.Service<MakeWatchAddress>()(
	"kira/MakeWatchAddress",
	{
		args: { id: Schema.String, door: Schema.NullOr(Schema.String) },
		success: Schema.String,
		error: Failure,
		invalidates: () => [BotWatches],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, door }) =>
					UiRpc.wrap(
						Effect.map(client.BotWatchAddress({ id }), ({ path }) =>
							hookAddress(door, globalThis.location?.origin ?? "", path),
						),
					),
		),
	)
}

/** Says where a watch runs: a chat of its own, or its person's conversation with the bot. */
export class SetWatchRunsIn extends UiRpc.CommandService<SetWatchRunsIn>()("kira/SetWatchRunsIn", {
	group: Api,
	client: KiraClient,
	tag: "BotWatchRunsIn",
	invalidates: () => [BotWatches],
}) {}

/** Takes a watch away. */
export class RemoveBotWatch extends UiRpc.CommandService<RemoveBotWatch>()("kira/RemoveBotWatch", {
	group: Api,
	client: KiraClient,
	tag: "BotWatchRemove",
	invalidates: () => [BotWatches],
}) {}

/** Takes a task away. */
export class RemoveBotTask extends UiRpc.CommandService<RemoveBotTask>()("kira/RemoveBotTask", {
	group: Api,
	client: KiraClient,
	tag: "BotTaskRemove",
	invalidates: () => [BotTasks],
}) {}

/** What one of the caller's bots keeps: its notes by path. Private to the bot and its person. */
export class BotNotes extends UiRpc.QueryService<BotNotes>()("kira/BotNotes", {
	group: Api,
	client: KiraClient,
	tag: "BotNotes",
	staleTime: "15 seconds",
}) {}

/** One note, whole. */
export class BotNoteGet extends UiRpc.QueryService<BotNoteGet>()("kira/BotNoteGet", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteGet",
	staleTime: "15 seconds",
}) {}

/** The latest changes of a bot's notes, by it and by its person. */
export class BotNoteHistory extends UiRpc.QueryService<BotNoteHistory>()("kira/BotNoteHistory", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteHistory",
	staleTime: "15 seconds",
}) {}

/** The notes a shared bot proposed from a teammate's conversation, waiting for its person. */
export class BotNoteProposals extends UiRpc.QueryService<BotNoteProposals>()(
	"kira/BotNoteProposals",
	{
		group: Api,
		client: KiraClient,
		tag: "BotNoteProposals",
		staleTime: "15 seconds",
	},
) {}

/** Its person adds a proposed note, or dismisses it. */
export class AnswerNoteProposal extends UiRpc.CommandService<AnswerNoteProposal>()(
	"kira/AnswerNoteProposal",
	{
		group: Api,
		client: KiraClient,
		tag: "BotNoteProposalAnswer",
		invalidates: () => [BotNoteProposals, BotNotes],
	},
) {}

/** The cards a bot put in its conversation: what it suggests to its person. */
export class BotSuggestions extends UiRpc.QueryService<BotSuggestions>()("kira/BotSuggestions", {
	group: Api,
	client: KiraClient,
	tag: "BotSuggestions",
	staleTime: "15 seconds",
}) {}

/** Its person adds what it suggests, dismisses it, or undoes either. */
export class AnswerSuggestion extends UiRpc.CommandService<AnswerSuggestion>()(
	"kira/AnswerSuggestion",
	{
		group: Api,
		client: KiraClient,
		tag: "BotSuggestionAnswer",
		invalidates: () => [BotSuggestions, BotTasks, IssueDelegationOf],
	},
) {}

/** Whether a bot is its person's main bot, which checks in with them. */
export class BotCheckIn extends UiRpc.QueryService<BotCheckIn>()("kira/BotCheckIn", {
	group: Api,
	client: KiraClient,
	tag: "BotCheckIn",
	staleTime: "30 seconds",
}) {}

/** Makes a bot its person's main bot, or stops it checking in. */
export class SetBotCheckIn extends UiRpc.CommandService<SetBotCheckIn>()("kira/SetBotCheckIn", {
	group: Api,
	client: KiraClient,
	tag: "BotCheckInSet",
	invalidates: () => [BotCheckIn, BotTasks],
}) {}

/** Saves a note as its person edited it, against what they read. */
export class SaveBotNote extends UiRpc.CommandService<SaveBotNote>()("kira/SaveBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteSave",
	invalidates: () => [BotNotes, BotNoteGet, BotNoteHistory],
}) {}

/** Drops a note: its text stays in its history, to undo. */
export class DropBotNote extends UiRpc.CommandService<DropBotNote>()("kira/DropBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteDrop",
	invalidates: () => [BotNotes, BotNoteGet, BotNoteHistory],
}) {}

/** Undoes the newest change of a note. */
export class UndoBotNote extends UiRpc.CommandService<UndoBotNote>()("kira/UndoBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteUndo",
	invalidates: () => [BotNotes, BotNoteGet, BotNoteHistory],
}) {}

/** Where the work on an issue given to a bot stands, for the line under its delegate. */
export class IssueDelegationOf extends UiRpc.QueryService<IssueDelegationOf>()(
	"kira/IssueDelegation",
	{ group: Api, client: KiraClient, tag: "IssueDelegation", staleTime: "15 seconds" },
) {}

/** This file's services. */
export const HostedBotsData = together(
	refreshed(IssueDelegationOf),
	refreshed(BotNotes),
	refreshed(BotNoteProposals),
	held(AnswerNoteProposal),
	together(
		refreshed(BotSuggestions),
		held(AnswerSuggestion),
		refreshed(BotCheckIn),
		held(SetBotCheckIn),
	),
	refreshed(BotNoteGet),
	refreshed(BotNoteHistory),
	held(SaveBotNote),
	held(DropBotNote),
	held(UndoBotNote),
	refreshed(HostedBots),
	refreshed(HostedBotsShared),
	refreshed(BotChats),
	refreshed(BotChatGet),
	held(MakeHostedBot),
	held(EnsureDefaultHostedBot),
	refreshed(BotChatCosts),
	refreshed(BotSpend),
	refreshed(BotChatsMine),
	refreshed(ConversationsOpenedOf),
	held(ConversationOpened),
	refreshed(BotChatHandoffs),
	held(MakeHostedBot),
	held(EditHostedBot),
	refreshed(HostedBotsRetired),
	held(RestoreHostedBot),
	held(DeleteHostedBot),
	held(RetryHostedBot),
	held(StartBotChat),
	held(RetryBotChat),
	held(EditBotChat),
	refreshed(BotTasks),
	held(AddBotTask),
	held(EditBotTask),
	held(RunBotTask),
	refreshed(BotTaskRuns),
	held(RemoveBotTask),
	// a pipe takes twenty steps: what a bot does when something is said, and templates, in their own
	refreshed(BotWatches),
	held(AddBotWatch),
	held(PauseBotWatch),
	held(SetWatchRunsIn),
	held(MakeWatchAddress),
	held(SetHostedBot),
	held(RemoveBotWatch),
	refreshed(BotChatsMine),
	refreshed(BotTemplates),
	held(CopyBotTemplate),
	refreshed(BotsMuted),
	held(MuteBot),
	held(SeeBotChat),
)
