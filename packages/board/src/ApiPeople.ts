import { BotPlaces, BotPlacesChange } from "./BotPlaces.ts"
import { BotReaction, SAID_MOST } from "./BotReactions.ts"
import { EmojiMark } from "./Emoji.ts"
import { Approval } from "./Approvals.ts"
import { AsksMore } from "./AsksMore.ts"
import { BudgetStanding } from "./BotBudgets.ts"
import { BotFile, BotFileLooked, BotFileMade, BotFileOf, BotsBrought } from "./BotFile.ts"
import { HandoffCard } from "./BotHandoffs.ts"
import { HelperSet } from "./BotHelpers.ts"
import { NoteProposal } from "./BotNoteProposals.ts"
import { Note, NoteChange, NoteLine, NotePath, NoteMatches, NoteQuery } from "./BotNotes.ts"
import { BotLearning as Learning } from "./BotLearning.ts"
import { BotProgram } from "./BotPrograms.ts"
import { BotSuggestion, BotCheckIn as CheckIn, SuggestionAnswer } from "./BotSuggestions.ts"
import { Timeline, TimelineAsked } from "./BotTimeline.ts"
import { BotWatch, NewBotWatch, WatchId } from "./BotWatches.ts"
import { Bot, BotChoice, BotId, BotName, ClientName } from "./Bots.ts"
import { Made, MadeAsked } from "./ChatMade.ts"
import { ConnectionOfferShown, OfferId } from "./ConnectionOffers.ts"
import { AccountLabel, Connection, NewConnection } from "./Connections.ts"
import { RunsIn } from "./ConversationRuns.ts"
import { Cost, TaskSpent, TurnSpent } from "./Costs.ts"
import {
	BotChat,
	BotChatField,
	BotTemplate,
	BotVersion,
	BotVoice,
	ChatId,
	HostedBot,
	HostedBotChanges,
	NewBotChat,
	NewHostedBot,
	RetiredBot,
} from "./HostedBots.ts"
import { Machine, MachineId, MachineListed, MachineName } from "./Machines.ts"
import { OutwardPolicy } from "./Outward.ts"
import { Person, Role } from "./People.ts"
import { RefusalNoted } from "./Refusals.ts"
import { Refused } from "./Refused.ts"
import { Day, Session, SessionLine, UndoRun } from "./Sessions.ts"
import {
	AboutMe,
	NewSharedNote,
	SharedNote,
	SharedNoteChange,
	SharedNotesPage,
	SharedProposal,
} from "./SharedNotes.ts"
import { NewSkill, Skill, SkillChange, SkillIds, SkillLine } from "./Skills.ts"
import { Value } from "./Sql.ts"
import { NewStanding, Standing } from "./Standing.ts"
import { NewBotProgram, ProgramId, ServerTools } from "./ToolServers.ts"
import { Change, Id } from "./Values.ts"
import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Gated, Key, Take } from "./ApiShared.ts"

export class Me extends Rpc.make("Me", {
	success: Schema.Struct({
		email: Schema.String,
		/** Null for someone signed in who has not joined yet. */
		name: Schema.NullOr(Schema.String),
		/** The letters before an issue's number. */
		prefix: Schema.String,
		/**
		 * The prefixes the workspace had before, which still name its issues: a key written with one
		 * is still a link. None from an older server (withDecodingDefaultKey).
		 */
		formerPrefixes: Schema.Array(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([])),
		),
		/** Whether they may join: false for someone signed in who hasn't been invited. */
		mayJoin: Schema.Boolean,
		/** Nobody has joined yet: whoever joins first claims the workspace and picks its prefix. */
		claiming: Schema.Boolean,
		/**
		 * Whether this workspace has an agent service, which bots and coding sessions run on. A page
		 * that meets an older server reads it as none (withDecodingDefaultKey).
		 */
		agentService: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** Whether a tracker's address is set, to import from. None from an older server. */
		tracker: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	/** SignedOut when the request names nobody: a refusal like any other, not a broken call. */
	error: Refused,
}) {}

export class Join extends Rpc.make("Join", {
	payload: {
		name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
		/** The issue prefix, chosen once by whoever claims the workspace: one to five capitals. */
		prefix: Schema.optional(Schema.String),
	},
	error: Refused,
}) {}

export class People extends Rpc.make("People", {
	success: Schema.Array(Person),
	error: Refused,
}) {}

/** The apps the caller connected, newest first. */
/**
 * Every connected bot in the workspace, by its app's name and its person: what a
 * member needs to name someone else's bot in a message. `Bots` is the caller's own, in full.
 */
export class BotNames extends Rpc.make("BotNames", {
	success: Schema.Array(BotName),
	error: Refused,
}) {}

/** A connected bot as its person's list shows it: with its memory doc, once it has one. */
export const BotListed = Schema.Struct({
	...Bot.fields,
	memory: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})

export type BotListed = typeof BotListed.Type

export class Bots extends Rpc.make("Bots", {
	success: Schema.Array(BotListed),
	error: Refused,
}) {}

/** Ends an app's access. Only its person, on a screen. */
export class BotDisconnect extends Rpc.make("BotDisconnect", {
	payload: { id: BotId },
	success: Bot,
	error: Refused,
}) {}

/** Makes a key for the caller's scripts: a connected app of theirs, and its key, shown once and never kept. */
export class ScriptKeyMake extends Rpc.make("ScriptKeyMake", {
	payload: { name: ClientName },
	success: Schema.Struct({ bot: Bot, key: Schema.String }),
	error: Refused,
}) {}

/** The caller's own bots that live in kira, newest first. */
export class HostedBots extends Rpc.make("HostedBots", {
	success: Schema.Array(
		Schema.Struct({
			...HostedBot.fields,
			/** why it asks before more than its person set, while it does */
			asksMore: Schema.optional(AsksMore),
		}),
	),
	error: Refused,
}) {}

/** The bots teammates share with the caller, newest first: theirs to chat with, not to change. */
export class HostedBotsShared extends Rpc.make("HostedBotsShared", {
	success: Schema.Array(HostedBot),
	error: Refused,
}) {}

/** A template with what it does on its own: what a copy is given. */
export const BotTemplateWhole = Schema.Struct({
	...BotTemplate.fields,
	/** its person's name, to say whose it is */
	byName: Schema.String,
	tasks: Schema.Array(
		Schema.Struct({ prompt: Schema.String, cron: Schema.String, timezone: Schema.String }),
	),
	watches: Schema.Array(Schema.Struct({ prompt: Schema.String, phrase: Schema.String })),
	/** kira's own, not a teammate's: its tasks and watches arrive off */
	ready: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** what it is for, in a line; "" where nobody said */
	purpose: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
})

export type BotTemplateWhole = typeof BotTemplateWhole.Type

/** The bots kira has ready and those teammates offer as templates: each with what a copy of it starts with. */
export class BotTemplates extends Rpc.make("BotTemplates", {
	success: Schema.Array(BotTemplateWhole),
	error: Refused,
}) {}

/** The notes a shared bot proposed from a teammate's conversation, waiting for its person: each whole. */
export class BotNoteProposals extends Rpc.make("BotNoteProposals", {
	payload: { bot: BotId },
	success: Schema.Array(NoteProposal),
	error: Refused,
}) {}

/** Its person adds a proposed note, or dismisses it. Answers where it was kept (nowhere, if dismissed). */
export class BotNoteProposalAnswer extends Rpc.make("BotNoteProposalAnswer", {
	payload: { id: Schema.String, add: Schema.Boolean },
	success: Schema.Struct({ path: Schema.NullOr(Schema.String) }),
	error: Refused,
}) {}

/** The cards a bot put in its conversation with the caller: what it suggests, oldest first. */
export class BotSuggestions extends Rpc.make("BotSuggestions", {
	payload: { bot: BotId },
	success: Schema.Array(BotSuggestion),
	error: Refused,
}) {}

/** The caller adds what a bot suggests (the task is made, or the issue is the bot's), dismisses it, or undoes either. */
export class BotSuggestionAnswer extends Rpc.make("BotSuggestionAnswer", {
	payload: { id: Schema.String, answer: SuggestionAnswer },
	error: Refused,
}) {}

/** Has a file one of the caller's bots wrote on their computer put back as it was before. */
export class MachineActPutBack extends Rpc.make("MachineActPutBack", {
	payload: { act: Schema.String },
	error: Refused,
}) {}

/** Whether a bot is the caller's main bot, which checks in with them on weekday mornings. */
export class BotCheckIn extends Rpc.make("BotCheckIn", {
	payload: { bot: BotId },
	success: CheckIn,
	error: Refused,
}) {}

/** Makes a bot the caller's one main bot, or stops it checking in. */
export class BotCheckInSet extends Rpc.make("BotCheckInSet", {
	payload: { bot: BotId, on: Schema.Boolean, timezone: Schema.String },
	error: Refused,
}) {}

/** Whether a bot of the caller's keeps what it learns in their conversations, and what that cost. */
export class BotLearning extends Rpc.make("BotLearning", {
	payload: { bot: BotId },
	success: Learning,
	error: Refused,
}) {}

export class BotLearningSet extends Rpc.make("BotLearningSet", {
	payload: { bot: BotId, on: Schema.Boolean },
	error: Refused,
}) {}

/** The workspace's skills: how a job is done, for any bot. Drafts first, then by name. */
export class SkillList extends Rpc.make("SkillList", {
	payload: { archived: Schema.Boolean },
	success: Schema.Array(SkillLine),
	error: Refused,
}) {}

/** One skill whole, with its history. */
export class SkillGet extends Rpc.make("SkillGet", {
	payload: { id: Id },
	success: Schema.Struct({
		skill: Skill,
		history: Schema.Array(Change),
		/** for a draft that proposes a change: the saved skill of its name */
		over: Schema.NullOr(Skill).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** for one brought in: what in each of its files to look at first, by path */
		cautions: Schema.Array(Schema.Struct({ path: Schema.String, what: Schema.String })).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([])),
		),
	}),
	error: Refused,
}) {}

/** What a file of a skill holds, for a person to read before they save it; null when it is not text. */
export class SkillFileGet extends Rpc.make("SkillFileGet", {
	payload: { id: Id, digest: Schema.String },
	success: Schema.NullOr(Schema.String),
	error: Refused,
}) {}

/** Writes a skill. Any member, on a screen: a bot's are drafts, written at the door. */
export class SkillMake extends Rpc.make("SkillMake", {
	payload: { skill: NewSkill, key: Key },
	success: Skill,
	error: Refused,
}) {}

/** Saves what a person made of a skill, all of it or none: a draft becomes one bots can be given. */
export class SkillEdit extends Rpc.make("SkillEdit", {
	payload: { change: SkillChange, key: Key },
	success: Skill,
	error: Refused,
}) {}

/** Puts a skill away, or back. */
export class SkillArchive extends Rpc.make("SkillArchive", {
	payload: { id: Id, archived: Schema.Boolean, key: Key },
	success: Skill,
	error: Refused,
}) {}

/** What every bot here reads, what is proposed for it, and what the caller says of themselves to their own. */
export class SharedNotesGet extends Rpc.make("SharedNotesGet", {
	success: SharedNotesPage,
	error: Refused,
}) {}

/** One shared note whole, with its history. */
export class SharedNoteGet extends Rpc.make("SharedNoteGet", {
	payload: { id: Id },
	success: Schema.Struct({ note: SharedNote, history: Schema.Array(Change) }),
	error: Refused,
}) {}

/** Writes a shared note. Only who started the workspace: every bot reads it. */
export class SharedNoteMake extends Rpc.make("SharedNoteMake", {
	payload: { note: NewSharedNote, key: Key },
	success: SharedNote,
	error: Refused,
}) {}

/** Changes a shared note, all of it or none. */
export class SharedNoteEdit extends Rpc.make("SharedNoteEdit", {
	payload: { change: SharedNoteChange, key: Key },
	success: SharedNote,
	error: Refused,
}) {}

/** Puts a shared note away, or back. */
export class SharedNoteArchive extends Rpc.make("SharedNoteArchive", {
	payload: { id: Id, archived: Schema.Boolean, key: Key },
	success: SharedNote,
	error: Refused,
}) {}

/** Asks for a shared note, or another text for one: any member. */
export class SharedNotePropose extends Rpc.make("SharedNotePropose", {
	payload: { note: NewSharedNote },
	success: SharedProposal,
	error: Refused,
}) {}

/** Answers a proposed shared note: who writes them keeps or drops it, its own person sends it on or drops it. */
export class SharedNoteAnswer extends Rpc.make("SharedNoteAnswer", {
	payload: { id: Id, yes: Schema.Boolean, key: Key },
	error: Refused,
}) {}

/** Saves what the caller says of themselves to all of their bots. */
export class AboutMeSave extends Rpc.make("AboutMeSave", {
	payload: { text: Schema.String, was: Schema.String },
	success: AboutMe,
	error: Refused,
}) {}

/** Sets which skills a bot has. Only its person. */
export class HostedBotSkills extends Rpc.make("HostedBotSkills", {
	payload: { id: BotId, was: SkillIds, to: SkillIds, key: Key },
	success: HostedBot,
	error: Refused,
}) {}

/** The hand-offs a chat's bot made in it: the other bot with its mark, what it was handed, how its chat stands. */
export class BotChatHandoffs extends Rpc.make("BotChatHandoffs", {
	payload: { id: Schema.String },
	success: Schema.Array(HandoffCard),
	error: Refused,
}) {}

/** The helpers a chat's bot split its work among, set by set: whose each is, its part, and how it stands. */
export class BotChatHelpers extends Rpc.make("BotChatHelpers", {
	payload: { id: Schema.String },
	success: Schema.Array(HelperSet),
	error: Refused,
}) {}

/** Stops every helper of a set that is still at work; its bot is then told what there is. Only its person. */
export class BotHelpersStop extends Rpc.make("BotHelpersStop", {
	payload: { set: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Has the key of the caller's bot on their own machine forgotten: its conversations there are over at once. Only its person. */
export class BotKeysForget extends Rpc.make("BotKeysForget", {
	payload: { bot: BotId },
	success: Schema.Void,
	error: Refused,
}) {}

/** The programs of their own machine the caller gave their bot that runs there. Only its person. */
export class BotPrograms extends Rpc.make("BotPrograms", {
	payload: { bot: BotId },
	success: Schema.Array(BotProgram),
	error: Refused,
}) {}

/** Gives the caller's bot a program of the machine it runs on. It runs once they allow it there, and has no tool yet. */
export class BotProgramAdd extends Rpc.make("BotProgramAdd", {
	payload: { program: NewBotProgram },
	success: BotProgram,
	error: Refused,
}) {}

/** Has its machine start one that was allowed there and list its tools, for the caller to read. */
export class BotProgramCheck extends Rpc.make("BotProgramCheck", {
	payload: { id: ProgramId },
	success: BotProgram,
	error: Refused,
}) {}

/** Confirms the tools the bot may have of it, in the words the caller read. */
export class BotProgramConfirm extends Rpc.make("BotProgramConfirm", {
	payload: { id: ProgramId, tools: ServerTools },
	success: BotProgram,
	error: Refused,
}) {}

/** Takes one away from the caller's bot. */
export class BotProgramRemove extends Rpc.make("BotProgramRemove", {
	payload: { bot: BotId, id: ProgramId },
	success: Schema.Void,
	error: Refused,
}) {}

/** What a copy of a teammate's bot is: the bot, and what did not come with it, each said. */
export const HostedBotCopied = Schema.Struct({ bot: HostedBot, left: Schema.Array(Schema.String) })

export type HostedBotCopied = typeof HostedBotCopied.Type

/**
 * Copies a bot a teammate offers, or one of the caller's own: the bot, its tasks and its watches, in one change that makes
 * all of it or none. Only a member, on a screen, where this workspace has a host.
 */
export class HostedBotCopy extends Rpc.make("HostedBotCopy", {
	payload: {
		from: BotId,
		id: BotId,
		zone: Schema.String,
		/** only for one who never had a bot: a person who has one is answered with it */
		first: Schema.optional(Schema.Boolean),
	},
	success: HostedBotCopied,
	error: Refused,
}) {}

/** One of the caller's own bots as a file, or a group of them: what it was told and does on its own. */
export class BotFileGet extends Rpc.make("BotFileGet", {
	payload: { of: BotFileOf },
	success: BotFileMade,
	error: Refused,
}) {}

/** What bringing a file of bots in would do: how often the caller did already, and what would not come. */
export class BotFileLook extends Rpc.make("BotFileLook", {
	payload: { file: BotFile, zone: Schema.String },
	success: BotFileLooked,
	error: Refused,
}) {}

/** Makes a file's bots the caller's own, all of them or none. Only a member, on a screen, where this workspace has a host. */
export class BotFileBring extends Rpc.make("BotFileBring", {
	payload: {
		file: BotFile,
		zone: Schema.String,
		/** which time of this same file it is, 1 the first: sent again, it is the same bots */
		time: Schema.Int,
	},
	success: BotsBrought,
	error: Refused,
}) {}

/** Makes a bot that lives in kira. Only a member, on a screen, where this workspace has a host. */
export class HostedBotMake extends Rpc.make("HostedBotMake", {
	payload: { bot: NewHostedBot },
	success: HostedBot,
	error: Refused,
}) {}

/** Changes a bot's name, look, instructions or model. Only its person. */
export class HostedBotEdit extends Rpc.make("HostedBotEdit", {
	payload: { id: BotId, edit: HostedBotChanges },
	success: HostedBot,
	error: Refused,
}) {}

/** What a bot was told to do, each text of it, the newest first: for whoever may change it. */
export class HostedBotVersions extends Rpc.make("HostedBotVersions", {
	payload: { id: BotId },
	success: Schema.Array(BotVersion),
	error: Refused,
}) {}

/** The bots no longer here whose conversations the caller can read, and their own to bring back. */
export class HostedBotsRetired extends Rpc.make("HostedBotsRetired", {
	success: Schema.Array(RetiredBot),
	error: Refused,
}) {}

/** Brings a retired bot back as it was. Only its person. */
export class HostedBotRestore extends Rpc.make("HostedBotRestore", {
	payload: { id: BotId },
	success: HostedBot,
	error: Refused,
}) {}

/** Deletes a retired bot for good: nothing undoes it. Only its person. */
export class HostedBotDelete extends Rpc.make("HostedBotDelete", {
	payload: { id: BotId },
	error: Refused,
}) {}

/**
 * Retires a bot that lives in kira: its access ends, and its person can give it back. Only its
 * person. A page retires one through the server's own route, which stops its turns first.
 */
export class HostedBotRemove extends Rpc.make("HostedBotRemove", {
	payload: { id: BotId },
	success: Bot,
	error: Refused,
}) {}

/** Asks the host to make a bot again, after it refused or couldn't be reached. */
export class HostedBotRetry extends Rpc.make("HostedBotRetry", {
	payload: { id: BotId },
	error: Refused,
}) {}

/** The caller's chats with one of their bots, newest first. */
export class BotChats extends Rpc.make("BotChats", {
	payload: { bot: BotId },
	success: Schema.Array(BotChat),
	error: Refused,
}) {}

/** All the caller's chats, with every bot of theirs, newest first: what a list of their bots shows under each. */
export class BotChatsMine extends Rpc.make("BotChatsMine", {
	success: Schema.Array(BotChat),
	error: Refused,
}) {}

export class BotReplyPins extends Rpc.make("BotReplyPins", {
	success: Schema.Array(
		Schema.Struct({ chat: ChatId, turn: Schema.String, title: Schema.NullOr(Schema.String) }),
	),
	error: Refused,
}) {}
export class BotReplyPin extends Rpc.make("BotReplyPin", {
	payload: {
		chat: ChatId,
		turn: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
		pinned: Schema.Boolean,
	},
	success: Schema.Void,
	error: Refused,
}) {}

/** The emoji the caller put on the answers in one of their chats. */
export class BotReplyReactions extends Rpc.make("BotReplyReactions", {
	payload: { chat: ChatId },
	success: Schema.Array(BotReaction),
	error: Refused,
}) {}
/** Puts the caller's emoji on an answer, or takes it off; `said` is how the answer begins, for the bot. */
export class BotReplyReact extends Rpc.make("BotReplyReact", {
	payload: {
		chat: ChatId,
		turn: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
		emoji: EmojiMark,
		on: Schema.Boolean,
		said: Schema.String.check(Schema.isMaxLength(SAID_MOST)),
	},
	success: Schema.Void,
	error: Refused,
}) {}

/** One of the caller's chats. */
export class BotChatGet extends Rpc.make("BotChatGet", {
	payload: { id: ChatId },
	success: BotChat,
	error: Refused,
}) {}

/** What each turn of one of the caller's chats cost, in order: those whose cost was read. */
export class BotChatCosts extends Rpc.make("BotChatCosts", {
	payload: { id: ChatId },
	success: Schema.Array(TurnSpent),
	error: Refused,
}) {}

/**
 * What a bot costs, to everyone who can open it: the money is the workspace's. `tasks` are its
 * person's, so a teammate is given none.
 */
export class BotSpend extends Rpc.make("BotSpend", {
	payload: { bot: BotId },
	success: Schema.Struct({
		/** what its conversations cost this calendar month (UTC), with everyone; null when none was read */
		month: Schema.NullOr(Cost),
		standing: BudgetStanding,
		tasks: Schema.Array(TaskSpent),
	}),
	error: Refused,
}) {}

/** What its bot made or changed in kira from one of the caller's chats, as its cards show it. */
export class BotChatMade extends Rpc.make("BotChatMade", {
	payload: { id: ChatId, asked: MadeAsked },
	success: Schema.Array(Made),
	error: Refused,
}) {}

/** Starts a chat with one of the caller's bots, with its first message. */
export class BotChatStart extends Rpc.make("BotChatStart", {
	payload: { chat: NewBotChat },
	success: BotChat,
	error: Refused,
}) {}

/** Renames one of the caller's chats with a bot, or puts it away or back: put away, it leaves their lists. */
export class BotChatEdit extends Rpc.make("BotChatEdit", {
	payload: { id: ChatId, field: BotChatField, was: Value, to: Value, key: Key },
	success: BotChat,
	error: Refused,
}) {}

/**
 * The caller has a chat with a bot open, with the answer of `at` in it: it is unread no more.
 * Personal state: no history, and it never moves back.
 */
export class BotChatSeen extends Rpc.make("BotChatSeen", {
	payload: { id: ChatId, at: Schema.Int },
	success: Schema.Void,
	error: Refused,
}) {}

/** Where the caller last was, conversation by conversation: a chat or a group they opened or wrote in. */
export class ConversationsOpened extends Rpc.make("ConversationsOpened", {
	success: Schema.Array(Schema.Struct({ conversation: Schema.String, at: Schema.Int })),
	error: Refused,
}) {}

/**
 * The caller has a conversation open: a chat of theirs or a group. It is where they last were.
 * Personal state: no history, and it only moves forward.
 */
export class ConversationOpen extends Rpc.make("ConversationOpen", {
	payload: { id: Schema.String },
	success: Schema.Void,
	error: Refused,
}) {}

/** Marks the newest answer of a bot's conversation, or of one with several bots, unread again. Personal state. */
export class BotUnread extends Rpc.make("BotUnread", {
	payload: { item: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Where the caller keeps their conversations in the Bots sidebar: what is pinned, and their sections. */
export class BotPlacesGet extends Rpc.make("BotPlacesGet", {
	success: BotPlaces,
	error: Refused,
}) {}
export class BotPlacesSet extends Rpc.make("BotPlacesSet", {
	payload: { change: BotPlacesChange },
	success: Schema.Void,
	error: Refused,
}) {}

/** The bots the caller muted, by id. */
export class BotsMuted extends Rpc.make("BotsMuted", {
	success: Schema.Array(BotId),
	error: Refused,
}) {}

/** Mutes a bot for the caller, or stops: muted, its answers go to no inbox of theirs. Personal state. */
export class BotMute extends Rpc.make("BotMute", {
	payload: { id: BotId, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** How the caller hears each bot's answers read aloud, where they chose. */
export class BotVoices extends Rpc.make("BotVoices", {
	success: Schema.Array(BotVoice),
	error: Refused,
}) {}

/** Chooses it for one bot. Personal state. */
export class BotVoiceSet extends Rpc.make("BotVoiceSet", {
	payload: BotVoice,
	success: Schema.Void,
	error: Refused,
}) {}

/** Asks for a chat's run again, after the host wouldn't start it. */
export class BotChatRetry extends Rpc.make("BotChatRetry", {
	payload: { id: ChatId },
	error: Refused,
}) {}

/** What one of the caller's bots does when a message in a channel says something, oldest first. */
export class BotWatches extends Rpc.make("BotWatches", {
	payload: { bot: BotId },
	success: Schema.Array(BotWatch),
	error: Refused,
}) {}

/** Sets one of the caller's bots to start a chat when a message says a phrase. */
export class BotWatchAdd extends Rpc.make("BotWatchAdd", {
	payload: { watch: NewBotWatch },
	success: BotWatch,
	error: Refused,
}) {}

/** Pauses a watch, or turns it back on. */
export class BotWatchPause extends Rpc.make("BotWatchPause", {
	payload: { id: WatchId, paused: Schema.Boolean },
	success: BotWatch,
	error: Refused,
}) {}

/** A webhook watch's address, made anew: its path with the secret in it, shown once and never kept. */
export class BotWatchAddress extends Rpc.make("BotWatchAddress", {
	payload: { id: WatchId },
	success: Schema.Struct({ path: Schema.String }),
	error: Refused,
}) {}

/** Says where a watch runs: a chat of its own, or its person's conversation with the bot. */
export class BotWatchCheck extends Rpc.make("BotWatchCheck", {
	payload: { id: WatchId },
	success: BotWatch,
	error: Refused,
}) {}

export class BotWatchRunsIn extends Rpc.make("BotWatchRunsIn", {
	payload: { id: WatchId, runsIn: RunsIn },
	success: BotWatch,
	error: Refused,
}) {}

/** Takes a watch away; the chats it started stay. */
export class BotWatchRemove extends Rpc.make("BotWatchRemove", {
	payload: { id: WatchId },
	error: Refused,
}) {}

/** What a bot of the caller's keeps: its notes by path, and whether its old memory could not be moved. */
const BotNotesListed = Schema.Struct({
	notes: Schema.Array(NoteLine),
	/** the old memory doc holds words that were not moved into a note (they are too long to be one) */
	unmoved: Schema.Boolean,
})

export class BotNotes extends Rpc.make("BotNotes", {
	payload: { bot: BotId },
	success: BotNotesListed,
	error: Refused,
}) {}

export class BotNoteSearch extends Rpc.make("BotNoteSearch", {
	payload: { bot: BotId, query: NoteQuery },
	success: NoteMatches,
	error: Refused,
}) {}

/** One note, whole: its bot's person reads it, nobody else. */
export class BotNoteGet extends Rpc.make("BotNoteGet", {
	payload: { bot: BotId, path: Schema.String },
	success: Schema.NullOr(Note),
	error: Refused,
}) {}

/** Saves a note as its person edited it: `base` is what they read, "" for a new note. */
export class BotNoteSave extends Rpc.make("BotNoteSave", {
	payload: { bot: BotId, path: NotePath, text: Schema.String, base: Schema.String },
	success: Note,
	error: Refused,
}) {}

/** Drops a note. Its text stays in its history, to undo. */
export class BotNoteDrop extends Rpc.make("BotNoteDrop", {
	payload: { bot: BotId, path: Schema.String },
	error: Refused,
}) {}

/** The latest changes of one note, or of all a bot's, newest first. */
export class BotNoteHistory extends Rpc.make("BotNoteHistory", {
	payload: { bot: BotId, path: Schema.NullOr(Schema.String) },
	success: Schema.Array(NoteChange),
	error: Refused,
}) {}

/** Undoes the newest change of a note. */
export class BotNoteUndo extends Rpc.make("BotNoteUndo", {
	payload: { bot: BotId, seq: Schema.Int },
	error: Refused,
}) {}

/** The last change's number. A screen holding an older one reads its lists again. */
export class Pulse extends Rpc.make("Pulse", { success: Schema.Int, error: Refused }) {}

/** The newest refused commands: who sent each, which command, and why. Never what it was sent with. */
export class Refusals extends Rpc.make("Refusals", {
	payload: { take: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 })) },
	success: Schema.Array(RefusalNoted),
	error: Refused,
}) {}

/** Bots' sessions, the latest first: what each connected bot changed in one day. */
export class Sessions extends Rpc.make("Sessions", {
	payload: { take: Take },
	success: Schema.Array(Session),
	error: Refused,
}) {}

/** What one session changed, in the order it did. */
export class SessionChanges extends Rpc.make("SessionChanges", {
	payload: { bot: BotId, day: Day },
	success: Schema.Array(SessionLine),
	error: Refused,
}) {}

/** Everything one of the caller's bots did, or all of them, newest first: its runs, changes, refusals and asks. */
export class BotTimeline extends Rpc.make("BotTimeline", {
	payload: { asked: TimelineAsked },
	success: Timeline,
	error: Refused,
}) {}

/** Puts back everything a session changed that still stands. People only. */
export class SessionUndo extends Rpc.make("SessionUndo", {
	payload: { bot: BotId, day: Day, key: Key },
	success: UndoRun,
	error: Refused,
}) {}

/** What undoing a session would do, line by line, without doing it. People only. */
export class SessionUndoPlan extends Rpc.make("SessionUndoPlan", {
	payload: { bot: BotId, day: Day },
	success: UndoRun,
	error: Refused,
}) {}

/** Marks a bot's session looked over, or takes the mark off. People only. */
export class SessionReview extends Rpc.make("SessionReview", {
	payload: { bot: BotId, day: Day, on: Schema.Boolean },
	error: Refused,
}) {}

/** The signed-in person names themselves anew: a member only, by the rule a name keeps at Join. */
export class PersonRename extends Rpc.make("PersonRename", {
	payload: { name: Schema.String },
	success: Person,
	error: Refused,
}) {}

/** Invites an address: its person joins when they first sign in, within 7 days: a member, or the role named. */
export class PersonInvite extends Rpc.make("PersonInvite", {
	payload: { email: Schema.String, role: Schema.optional(Role) },
	success: Person,
	error: Refused,
}) {}

/** Takes an invitation back before its person has signed in. */
export class PersonWithdraw extends Rpc.make("PersonWithdraw", {
	payload: { email: Schema.String },
	success: Schema.Void,
	error: Refused,
}) {}

/** Gives a member another role; made a viewer, what they had going stops. The last owner stays one; making or lowering an owner is an owner's. */
export class PersonSetRole extends Rpc.make("PersonSetRole", {
	payload: { email: Schema.String, role: Role },
	success: Person,
	error: Refused,
}) {}

/** Deletes now what the bots of a removed person can sign in to; left alone, it goes 30 days after they left. */
export class PersonEndSignIns extends Rpc.make("PersonEndSignIns", {
	payload: { email: Schema.String },
	success: Schema.Void,
	error: Refused,
}) {}

/**
 * Removes a member: their bots are disconnected, their work is unassigned, and the automations that
 * run as them turn off. Not the last member.
 */
export class PersonRemove extends Rpc.make("PersonRemove", {
	payload: {
		email: Schema.String,
		key: Key,
		/** the member asked to take those automations over; left out, whoever removes them */
		automationsTo: Schema.optional(Schema.String),
	},
	success: Schema.Void,
	error: Refused,
}) {}

/** Changes one of the choices a person has about their own bot: paused, may write, trusted. */
export class BotSet extends Rpc.make("BotSet", {
	payload: { id: BotId, choice: BotChoice, to: Schema.Boolean },
	success: Bot,
	error: Refused,
}) {}

/** The held commands waiting for a person's yes or no, oldest first. Every member sees them. */
export class Approvals extends Rpc.make("Approvals", {
	success: Schema.Array(Approval),
	error: Refused,
}) {}

/** The latest approvals, whatever became of them. */
export class ApprovalsPast extends Rpc.make("ApprovalsPast", {
	payload: { take: Take },
	success: Schema.Array(Approval),
	error: Refused,
}) {}

/** A person's yes or no to a held command. On a yes it runs once, as the bot that sent it. */
export class ApprovalAnswer extends Rpc.make("ApprovalAnswer", {
	payload: {
		id: Id,
		yes: Schema.Boolean,
		/** said in a call with the bot: taken only where the approval may be answered `aloud` */
		spoken: Schema.optional(Schema.Boolean),
	},
	success: Schema.Struct({
		...Approval.fields,
		/** the public link the yes made: this answer alone holds it, as kira keeps none */
		link: Schema.optional(Schema.String),
	}),
	error: Refused,
}) {}

/**
 * Every machine in the workspace, the newest first, each with whether its line is up.
 * A person's to read, never a bot's.
 */
export class Machines extends Rpc.make("Machines", {
	success: Schema.Array(MachineListed),
	error: Refused,
}) {}

/** Renames one of the caller's machines. Personal state: no history. */
export class MachineRename extends Rpc.make("MachineRename", {
	payload: { id: MachineId, name: MachineName },
	success: Machine,
	error: Refused,
}) {}

/** Revokes one of the caller's machines: it may not connect again. */
export class MachineRevoke extends Rpc.make("MachineRevoke", {
	payload: { id: MachineId },
	success: Machine,
	error: Refused,
}) {}

/** An agent's connections, or every one: servers, states and the tools a person confirmed. */
export class Connections extends Rpc.make("Connections", {
	payload: { owner: Schema.optional(Schema.String) },
	success: Schema.Array(Connection),
	error: Refused,
}) {}

/** One connection. */
export class ConnectionGet extends Rpc.make("ConnectionGet", {
	payload: { id: Id },
	success: Connection,
	error: Refused,
}) {}

/** Gives one of the person's own agents (or the workspace) an outside server, to be checked. People only. */
export class ConnectionStart extends Rpc.make("ConnectionStart", {
	payload: {
		connection: NewConnection,
		/** the bot's offer it is begun for: that bot takes it, in the same write */
		offer: Schema.optional(OfferId),
		/** the caller's bot whose page it is connected from: that bot takes it, in the same write */
		bot: Schema.optional(BotId),
		key: Key,
	},
	success: Connection,
	error: Refused,
}) {}

/** The apps a bot of the caller's has offered to use, and they have not answered or not finished connecting. */
export class ConnectionOffers extends Rpc.make("ConnectionOffers", {
	payload: { bot: BotId },
	success: Schema.Array(ConnectionOfferShown),
	error: Refused,
}) {}

/** The caller has the bot take the connection the workspace has already. People only. */
export class ConnectionOfferTake extends Rpc.make("ConnectionOfferTake", {
	payload: { id: OfferId, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** The caller says not now to a bot's offer. People only. */
export class ConnectionOfferDecline extends Rpc.make("ConnectionOfferDecline", {
	payload: { id: OfferId },
	error: Refused,
}) {}

/** Whether one of the person's bots takes a workspace connection's tools. People only. */
export class ConnectionAttach extends Rpc.make("ConnectionAttach", {
	payload: { id: Id, bot: Id, on: Schema.Boolean, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** Confirms the tools a check found, by the found list's digest: those named are listed. People only. */
export class ConnectionConfirm extends Rpc.make("ConnectionConfirm", {
	payload: { id: Id, was: Schema.String, tools: Schema.Array(Schema.String), key: Key },
	success: Connection,
	error: Refused,
}) {}

/**
 * Confirms one tool by its name, once the agent service has found it through the connection's
 * credential: the host can check a tool by name but can't list them. People only.
 */
export class ConnectionToolName extends Rpc.make("ConnectionToolName", {
	payload: { id: Id, tool: Schema.String, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** What a connection's account is called; null takes the name away. People only. */
export class ConnectionLabel extends Rpc.make("ConnectionLabel", {
	payload: {
		id: Id,
		was: Schema.NullOr(Schema.String),
		to: Schema.NullOr(AccountLabel),
		key: Key,
	},
	success: Connection,
	error: Refused,
}) {}

/** Whether what a connection reads may carry words from outside. People only. */
export class ConnectionBringsOutside extends Rpc.make("ConnectionBringsOutside", {
	payload: { id: Id, was: Schema.Boolean, to: Schema.Boolean, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** A tool's policy (Outward.ts). People only. */
export class ToolPolicySet extends Rpc.make("ToolPolicySet", {
	payload: { connection: Id, tool: Schema.String, was: OutwardPolicy, to: OutwardPolicy, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** Checks a broken connection again. People only. */
export class ConnectionReconnect extends Rpc.make("ConnectionReconnect", {
	payload: { id: Id, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** Disconnects a connection for good. People only. */
export class ConnectionDisconnect extends Rpc.make("ConnectionDisconnect", {
	payload: { id: Id, key: Key },
	success: Connection,
	error: Refused,
}) {}

/** A connection's standing approvals, active first. */
export class StandingList extends Rpc.make("StandingList", {
	payload: { connection: Id },
	success: Schema.Array(Standing),
	error: Refused,
}) {}

/** Lets a bot use one tool without asking, within the fields fixed, for so many uses. People only. */
export class StandingGrant extends Rpc.make("StandingGrant", {
	payload: { standing: NewStanding, key: Key },
	success: Standing,
	error: Refused,
}) {}

/** Takes a standing approval back. People only. */
export class StandingRevoke extends Rpc.make("StandingRevoke", {
	payload: { id: Id, key: Key },
	success: Standing,
	error: Refused,
}) {}
export const PeopleCalls = RpcGroup.make(
	People,
	Bots,
	BotNames,
	BotDisconnect,
	ScriptKeyMake,
	HostedBots,
	HostedBotsShared,
	HostedBotMake,
	HostedBotCopy,
	BotFileGet,
	BotFileLook,
	BotFileBring,
	HostedBotEdit,
	HostedBotVersions,
	HostedBotRemove,
	HostedBotsRetired,
	HostedBotRestore,
	HostedBotDelete,
	HostedBotRetry,
	BotChats,
	BotChatsMine,
	BotReplyPins,
	BotReplyPin,
	BotReplyReactions,
	BotReplyReact,
	BotChatGet,
	BotChatMade,
	BotChatCosts,
	BotSpend,
	BotChatHandoffs,
	BotChatHelpers,
	BotHelpersStop,
	BotKeysForget,
	BotPrograms,
	BotProgramAdd,
	BotProgramCheck,
	BotProgramConfirm,
	BotProgramRemove,
	BotChatStart,
	BotChatEdit,
	BotChatSeen,
	ConversationsOpened,
	ConversationOpen,
	BotUnread,
	BotPlacesGet,
	BotPlacesSet,
	BotsMuted,
	BotMute,
	BotVoices,
	BotVoiceSet,
	BotChatRetry,
	BotNotes,
	BotNoteSearch,
	BotNoteGet,
	BotNoteSave,
	BotNoteDrop,
	BotNoteHistory,
	BotNoteUndo,
	BotNoteProposals,
	BotNoteProposalAnswer,
	BotSuggestions,
	BotSuggestionAnswer,
	MachineActPutBack,
	BotCheckIn,
	BotCheckInSet,
	BotLearning,
	BotLearningSet,
	SkillList,
	SkillGet,
	SkillFileGet,
	SkillMake,
	SkillEdit,
	SkillArchive,
	SharedNotesGet,
	SharedNoteGet,
	SharedNoteMake,
	SharedNoteEdit,
	SharedNoteArchive,
	SharedNotePropose,
	SharedNoteAnswer,
	AboutMeSave,
	HostedBotSkills,
	BotTemplates,
	BotWatches,
	BotWatchAdd,
	BotWatchPause,
	BotWatchCheck,
	BotWatchRunsIn,
	BotWatchAddress,
	BotWatchRemove,
	Pulse,
	ConnectionAttach,
	Connections,
	ConnectionGet,
	ConnectionStart,
	ConnectionOffers,
	ConnectionOfferTake,
	ConnectionOfferDecline,
	ConnectionConfirm,
	ConnectionToolName,
	ConnectionLabel,
	ConnectionBringsOutside,
	ToolPolicySet,
	ConnectionReconnect,
	ConnectionDisconnect,
	StandingList,
	StandingGrant,
	StandingRevoke,
	PersonRename,
	PersonInvite,
	PersonWithdraw,
	PersonSetRole,
	PersonRemove,
	PersonEndSignIns,
	BotSet,
	Approvals,
	ApprovalsPast,
	ApprovalAnswer,
	Refusals,
	Sessions,
	SessionChanges,
	BotTimeline,
	SessionUndo,
	SessionUndoPlan,
	SessionReview,
	Machines,
	MachineRename,
	MachineRevoke,
)
	.middleware(Gated)
	.add(Me, Join)
