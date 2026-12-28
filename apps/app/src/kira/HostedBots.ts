import { SentFiles } from "@kira/board/SentWith"
import { Api, HostedBotCopied } from "@kira/board/Api"
import { BotId } from "@kira/board/Bots"
import { BotWatch, WatchKind } from "@kira/board/BotWatches"
import { AppAsked, PageAsked } from "@kira/board/WatchedPages"
import { RunsIn } from "@kira/board/ConversationRuns"
import { BotChat, BotChatField, HostedBot } from "@kira/board/HostedBots"
import { Value } from "@kira/board/Sql"
import { BotProgramRuns } from "@kira/board/ToolServers"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { hookAddress } from "./Automations.ts"
import { ChatAppOf } from "./ChatApps.ts"
import { Failure, KiraClient, together, held, madeOnce, refreshed, withClient } from "./Client.ts"
import { BotNames, Bots } from "./Workspace.ts"

// Bots that live in kira: each a bot of its person's, made on the agents' host, that they chat
// with. What the host says in a chat streams from the server (see BotChat.ts); these are the
// board's records of them.

/** The caller's own bots that live in kira, newest first. */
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
	// paused, it answers no chat app linked to it either
	invalidates: () => [Bots, BotNames, ChatAppOf, ...MADE_BOTS],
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

export class BotReplyPins extends UiRpc.QueryService<BotReplyPins>()("kira/BotReplyPins", {
	group: Api,
	client: KiraClient,
	tag: "BotReplyPins",
	staleTime: "10 seconds",
}) {}
export class PinBotReply extends UiRpc.CommandService<PinBotReply>()("kira/PinBotReply", {
	group: Api,
	client: KiraClient,
	tag: "BotReplyPin",
	invalidates: () => [BotReplyPins],
}) {}

export class BotReplyReactions extends UiRpc.QueryService<BotReplyReactions>()(
	"kira/BotReplyReactions",
	{ group: Api, client: KiraClient, tag: "BotReplyReactions", staleTime: "10 seconds" },
) {}
export class ReactToBotReply extends UiRpc.CommandService<ReactToBotReply>()(
	"kira/ReactToBotReply",
	{
		group: Api,
		client: KiraClient,
		tag: "BotReplyReact",
		invalidates: ({ chat }) => [BotReplyReactions.entry({ chat })],
	},
) {}

/** All the caller's chats, with every bot of theirs, newest first. */
export class BotChatsMine extends UiRpc.QueryService<BotChatsMine>()("kira/BotChatsMine", {
	group: Api,
	client: KiraClient,
	tag: "BotChatsMine",
	staleTime: "10 seconds",
}) {}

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

/** The caller has a conversation open, a chat or a group: where they last were. */
export class OpenConversation extends UiRpc.CommandService<OpenConversation>()(
	"kira/OpenConversation",
	{
		group: Api,
		client: KiraClient,
		tag: "ConversationOpen",
		invalidates: () => [ConversationsOpenedOf],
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

/** The helpers a chat's bot split its work among, and how each stands. */
export class BotChatHelpers extends UiRpc.QueryService<BotChatHelpers>()("kira/BotChatHelpers", {
	group: Api,
	client: KiraClient,
	tag: "BotChatHelpers",
	staleTime: "5 seconds",
}) {}

/** Stops every helper of a set that is still at work. */
export class StopHelpers extends UiRpc.CommandService<StopHelpers>()("kira/StopHelpers", {
	group: Api,
	client: KiraClient,
	tag: "BotHelpersStop",
	invalidates: () => [BotChatHelpers],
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

/** The bots teammates offer as templates, each with what a copy starts with. */
export class BotTemplates extends UiRpc.QueryService<BotTemplates>()("kira/BotTemplates", {
	group: Api,
	client: KiraClient,
	tag: "BotTemplates",
	staleTime: "1 minute",
}) {}

/**
 * Makes a bot of the caller's own from a teammate's template, or from another of theirs: what it is
 * told and its model, its tasks and its watches. Its memory, chats and connections stay behind.
 */
export class CopyBot extends AppCommand.Service<CopyBot>()("kira/CopyBot", {
	args: {
		from: BotId,
		/** only for one who never had a bot: a person who has one is answered with it */
		first: Schema.optional(Schema.Boolean),
	},
	success: HostedBotCopied,
	error: Failure,
	invalidates: () => [...MADE_BOTS, Bots, BotNames],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ from, first }) =>
					UiRpc.wrap(
						Effect.gen(function* () {
							// one call: the bot, its tasks (in this person's time zone) and its watches are made
							// all together or not at all, and what did not come with it is named in the answer
							return yield* client.HostedBotCopy({
								from,
								...(first === undefined ? {} : { first }),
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
	// its monthly limit too, at which a chat app linked to it rests; moved, its conversations on the
	// machine it left are over
	invalidates: ({ id }) => [
		...MADE_BOTS,
		Bots,
		BotNames,
		BotSpend,
		HostedBotVersions,
		BotProgramsOf.entry({ bot: id }),
		ChatAppOf,
		BotChats,
		BotChatsMine,
		BotChatGet,
	],
}) {}

/** Has the key of a bot on its person's machine forgotten: its conversations there end at once. */
export class ForgetBotKeys extends UiRpc.CommandService<ForgetBotKeys>()("kira/ForgetBotKeys", {
	group: Api,
	client: KiraClient,
	tag: "BotKeysForget",
	invalidates: () => [BotChats, BotChatsMine, BotChatGet],
}) {}

/** The programs of their own machine the caller gave a bot that runs there. */
export class BotProgramsOf extends UiRpc.QueryService<BotProgramsOf>()("kira/BotPrograms", {
	group: Api,
	client: KiraClient,
	tag: "BotPrograms",
	staleTime: "10 seconds",
}) {}

/** Gives a bot another: its id made here. */
export class AddBotProgram extends AppCommand.Service<AddBotProgram>()("kira/AddBotProgram", {
	args: { bot: Schema.String, machine: Schema.String, ...BotProgramRuns.fields },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ bot }) => [BotProgramsOf.entry({ bot })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) => (program) =>
				Effect.flatMap(newId("program"), (id) =>
					Effect.asVoid(UiRpc.wrap(client.BotProgramAdd({ program: { id, ...program } }))),
				),
		),
	)
}

/** Has its machine start one and list its tools. */
export class CheckBotProgram extends UiRpc.CommandService<CheckBotProgram>()(
	"kira/CheckBotProgram",
	{
		group: Api,
		client: KiraClient,
		tag: "BotProgramCheck",
		invalidates: () => [BotProgramsOf],
	},
) {}

/** Confirms the tools the bot may have of one. */
export class ConfirmBotProgram extends UiRpc.CommandService<ConfirmBotProgram>()(
	"kira/ConfirmBotProgram",
	{
		group: Api,
		client: KiraClient,
		tag: "BotProgramConfirm",
		invalidates: () => [BotProgramsOf],
	},
) {}

/** Takes one away. */
export class RemoveBotProgram extends UiRpc.CommandService<RemoveBotProgram>()(
	"kira/RemoveBotProgram",
	{
		group: Api,
		client: KiraClient,
		tag: "BotProgramRemove",
		invalidates: () => [BotProgramsOf],
	},
) {}

/** Each text a bot was told to do, the newest first. */
export class HostedBotVersions extends UiRpc.QueryService<HostedBotVersions>()(
	"kira/HostedBotVersions",
	{
		group: Api,
		client: KiraClient,
		tag: "HostedBotVersions",
		staleTime: "10 seconds",
	},
) {}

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
		/** the conversation it is a side question of */
		asideOf: Schema.optional(Schema.String),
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
				({ bot, text, id: made, main, asideOf, attached = [] }) =>
					Effect.flatMap(made === undefined ? newId("chat") : Effect.succeed(made), (id) =>
						madeOnce(
							UiRpc.wrap(
								client.BotChatStart({
									chat: {
										id,
										bot,
										text,
										zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
										...(main === true ? { main } : {}),
										...(asideOf === undefined ? {} : { asideOf }),
										...(attached.length === 0 ? {} : { attached }),
									},
								}),
							),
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

/** How the person hears each bot's answers read aloud, where they chose. */
export class BotVoicesOf extends UiRpc.QueryService<BotVoicesOf>()("kira/BotVoicesOf", {
	group: Api,
	client: KiraClient,
	tag: "BotVoices",
	staleTime: "1 minute",
}) {}
export class SetBotVoice extends UiRpc.CommandService<SetBotVoice>()("kira/SetBotVoice", {
	group: Api,
	client: KiraClient,
	tag: "BotVoiceSet",
	invalidates: () => [BotVoicesOf],
}) {}

/** Where the person keeps their conversations in the Bots sidebar. */
export class BotPlacesOf extends UiRpc.QueryService<BotPlacesOf>()("kira/BotPlacesOf", {
	group: Api,
	client: KiraClient,
	tag: "BotPlacesGet",
	staleTime: "1 minute",
}) {}
export class SetBotPlaces extends UiRpc.CommandService<SetBotPlaces>()("kira/SetBotPlaces", {
	group: Api,
	client: KiraClient,
	tag: "BotPlacesSet",
	invalidates: () => [BotPlacesOf],
}) {}
/** Makes a section, last, with this conversation in it. */
export class MakeBotSection extends AppCommand.Service<MakeBotSection>()("kira/MakeBotSection", {
	args: { name: Schema.String, item: Schema.String },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [BotPlacesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ name, item }) =>
					Effect.flatMap(newId("section"), (id) =>
						UiRpc.wrap(client.BotPlacesSet({ change: { _tag: "SectionMade", id, name, item } })),
					),
		),
	)
}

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
		page: Schema.optional(PageAsked),
		app: Schema.optional(AppAsked),
	},
	success: BotWatch,
	error: Failure,
	invalidates: () => [BotWatches],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ bot, prompt, phrase, runsIn, kind, event, filters, page, app }) =>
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
									...(page === undefined ? {} : { page }),
									...(app === undefined ? {} : { app }),
								},
							}),
						),
					),
		),
	)
}

/** Has a watched page read, or a watched app asked, now, whenever that was to be next. */
export class CheckWatchedPage extends UiRpc.CommandService<CheckWatchedPage>()(
	"kira/CheckWatchedPage",
	{
		group: Api,
		client: KiraClient,
		tag: "BotWatchCheck",
		invalidates: () => [BotWatches],
	},
) {}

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

/** What one of the caller's bots keeps: its notes by path. Private to the bot and its person. */
export class BotNotes extends UiRpc.QueryService<BotNotes>()("kira/BotNotes", {
	group: Api,
	client: KiraClient,
	tag: "BotNotes",
	staleTime: "15 seconds",
}) {}

export class BotNoteSearch extends UiRpc.QueryService<BotNoteSearch>()("kira/BotNoteSearch", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteSearch",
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
		invalidates: () => [BotNoteProposals, BotNoteGet, BotNotes, BotNoteSearch],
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
		invalidates: () => [BotSuggestions, IssueDelegationOf],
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
	invalidates: () => [BotCheckIn],
}) {}

/** Whether a bot keeps what it learns in its person's conversations, and what that cost this month. */
export class BotLearning extends UiRpc.QueryService<BotLearning>()("kira/BotLearning", {
	group: Api,
	client: KiraClient,
	tag: "BotLearning",
	staleTime: "30 seconds",
}) {}

/** Turns that on, for what is said from then on, or off. */
export class SetBotLearning extends UiRpc.CommandService<SetBotLearning>()("kira/SetBotLearning", {
	group: Api,
	client: KiraClient,
	tag: "BotLearningSet",
	invalidates: () => [BotLearning],
}) {}

/** Saves a note as its person edited it, against what they read. */
export class SaveBotNote extends UiRpc.CommandService<SaveBotNote>()("kira/SaveBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteSave",
	invalidates: () => [BotNotes, BotNoteSearch, BotNoteGet, BotNoteHistory],
}) {}

/** Drops a note: its text stays in its history, to undo. */
export class DropBotNote extends UiRpc.CommandService<DropBotNote>()("kira/DropBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteDrop",
	invalidates: () => [BotNotes, BotNoteSearch, BotNoteGet, BotNoteHistory],
}) {}

/** Undoes the newest change of a note. */
export class UndoBotNote extends UiRpc.CommandService<UndoBotNote>()("kira/UndoBotNote", {
	group: Api,
	client: KiraClient,
	tag: "BotNoteUndo",
	invalidates: () => [BotNotes, BotNoteSearch, BotNoteGet, BotNoteHistory],
}) {}

/** Where the work on an issue given to a bot stands, for the line under its delegate. */
export class IssueDelegationOf extends UiRpc.QueryService<IssueDelegationOf>()(
	"kira/IssueDelegation",
	{ group: Api, client: KiraClient, tag: "IssueDelegation", staleTime: "15 seconds" },
) {}

/** This file's services. */
export const HostedBotsData = together(
	refreshed(IssueDelegationOf, "IssueDelegation"),
	refreshed(BotNotes, "BotNotes"),
	refreshed(BotNoteSearch, "BotNoteSearch"),
	refreshed(BotNoteProposals, "BotNoteProposals"),
	held(AnswerNoteProposal),
	together(
		refreshed(BotSuggestions, "BotSuggestions"),
		held(AnswerSuggestion),
		refreshed(BotCheckIn, "BotCheckIn"),
		held(SetBotCheckIn),
		refreshed(BotLearning, "BotLearning"),
		held(SetBotLearning),
	),
	refreshed(BotNoteGet, "BotNoteGet"),
	refreshed(BotNoteHistory, "BotNoteHistory"),
	held(SaveBotNote),
	held(DropBotNote),
	held(UndoBotNote),
	refreshed(HostedBots, "HostedBots"),
	refreshed(HostedBotsShared, "HostedBotsShared"),
	refreshed(BotChats, "BotChats"),
	together(refreshed(BotReplyPins, "BotReplyPins"), held(PinBotReply)),
	together(refreshed(BotReplyReactions, "BotReplyReactions"), held(ReactToBotReply)),
	refreshed(BotChatGet, "BotChatGet"),
	held(MakeHostedBot),
	refreshed(BotChatCosts, "BotChatCosts"),
	refreshed(BotSpend, "BotSpend"),
	refreshed(BotChatsMine, "BotChatsMine"),
	refreshed(ConversationsOpenedOf, "ConversationsOpened"),
	together(
		refreshed(BotChatHandoffs, "BotChatHandoffs"),
		refreshed(BotChatHelpers, "BotChatHelpers"),
		held(StopHelpers),
	),
	held(EditHostedBot),
	together(
		refreshed(HostedBotsRetired, "HostedBotsRetired"),
		refreshed(HostedBotVersions, "HostedBotVersions"),
	),
	together(held(RestoreHostedBot), held(ForgetBotKeys)),
	together(
		refreshed(BotProgramsOf, "BotPrograms"),
		held(AddBotProgram),
		held(CheckBotProgram),
		held(ConfirmBotProgram),
		held(RemoveBotProgram),
	),
	held(DeleteHostedBot),
	held(RetryHostedBot),
	held(StartBotChat),
	held(RetryBotChat),
	held(EditBotChat),
	// a pipe takes twenty steps: what a bot does when something is said, and templates, in their own
	refreshed(BotWatches, "BotWatches"),
	held(AddBotWatch),
	held(CheckWatchedPage),
	held(PauseBotWatch),
	held(SetWatchRunsIn),
	held(MakeWatchAddress),
	held(SetHostedBot),
	held(RemoveBotWatch),
	refreshed(BotTemplates, "BotTemplates"),
	held(CopyBot),
	refreshed(BotsMuted, "BotsMuted"),
	held(MuteBot),
	refreshed(BotVoicesOf, "BotVoices"),
	held(SetBotVoice),
	refreshed(BotPlacesOf, "BotPlacesGet"),
	held(SetBotPlaces),
	held(MakeBotSection),
	held(SeeBotChat),
	held(OpenConversation),
)
