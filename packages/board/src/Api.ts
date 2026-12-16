import { AUTOMATION_HOOK_MOST } from "./HookSecret.ts"
import { Label, LabelField, NewLabel } from "./Labels.ts"
import {
	CodeComment,
	CodeCommentField,
	CodeNotes as NotesOnCode,
	NewCodeComment,
	ViewedMark,
} from "./CodeComments.ts"
import { CarryShown } from "./CarryWords.ts"
import { SessionTerminal } from "./CodeTerminals.ts"
import { BudgetStanding } from "./BotBudgets.ts"
import { Cost, TaskSpent, TurnSpent } from "./Costs.ts"
import { MilestoneField, MilestoneListed, Milestone, NewMilestone } from "./Milestones.ts"
import { NewStanding, Standing } from "./Standing.ts"
import { Connection, NewConnection } from "./Connections.ts"
import { OutwardPolicy } from "./Outward.ts"
import { Made, MadeAsked } from "./ChatMade.ts"
import { BotCheckIn as CheckIn, BotSuggestion, SuggestionAnswer } from "./BotSuggestions.ts"
import { BotTask, BotTaskChanges, NewBotTask, TaskId, TaskRun } from "./BotTasks.ts"
import { HandoffCard } from "./BotHandoffs.ts"
import { NoteProposal } from "./BotNoteProposals.ts"
import { BotWatch, NewBotWatch, WatchId } from "./BotWatches.ts"
import { RunsIn } from "./ConversationRuns.ts"
import { Note, NoteChange, NoteLine, NotePath } from "./BotNotes.ts"
import { Context, Effect, Schema } from "effect"
import { Rpc, RpcGroup, RpcMiddleware } from "effect/rpc"
import { DelegationState } from "./BotDelegations.ts"
import { Bot, BotChoice, BotId, BotName } from "./Bots.ts"
import { Approval, Asked } from "./Approvals.ts"
import {
	BotChat,
	BotChatField,
	ChatId,
	BotTemplate,
	HostedBot,
	HostedBotChanges,
	NewBotChat,
	NewHostedBot,
	RetiredBot,
} from "./HostedBots.ts"
import {
	CodeSession,
	CodeSessionField,
	CodeSessionFilter,
	CodeSessionListed,
	CodeTerminal as CodeTerminalReach,
	NewCodeSession,
	NewHostedSession,
} from "./CodeSessions.ts"
import { LinkShown, NewLink } from "./Links.ts"
import { SessionShown, SessionWork } from "./MachineWords.ts"
import { Import, PeopleMatches } from "./Imports.ts"
import { Timeline, TimelineAsked } from "./BotTimeline.ts"
import { Day, Session, SessionLine, UndoGroup, UndoRun } from "./Sessions.ts"
import { Attachment, AttachmentHome, NewAttachment } from "./Attachments.ts"
import { Contact, SeenContact } from "./Contacts.ts"
import { EmojiMark } from "./Emoji.ts"
import { File, FileHome } from "./Files.ts"
import { PinnedMessage } from "./Pins.ts"
import { GoBackLine } from "./GoBack.ts"
import { Machine, MachineId, MachineListed, MachineName } from "./Machines.ts"
import { StarredList, StarType } from "./Stars.ts"
import { IssueTemplate, NewIssueTemplate } from "./IssueTemplates.ts"
import { NewView, View, ViewField } from "./Views.ts"
import {
	ErrorField,
	ErrorGroup,
	ErrorListed,
	ErrorSample,
	ErrorState,
	ReleaseCount,
} from "./Errors.ts"
import { Deploy } from "./Deploys.ts"
import {
	Admitted,
	Automation,
	AutomationField,
	AutomationGlance,
	AutomationRun,
	Backlog,
	TriggerKept,
	AutomationVersion,
	Definition,
	DraftSaved,
	NewAutomation,
	Policies,
	RunListed,
	RunRead,
	TraceStep,
} from "./Automations.ts"
import { AutomationsOnRecord, RunOn } from "./AutomationHere.ts"
import { Repeat, Repeating } from "./Repeats.ts"
import { AutomationSecret, SecretName } from "./SecretRefs.ts"
import { AskId, SecretAskShown } from "./SecretAsks.ts"
import { NewSkill, Skill, SkillChange, SkillIds, SkillLine } from "./Skills.ts"
import { ChartAnswered, Dashboard, DashboardField, NewDashboard } from "./Dashboards.ts"
import { Answer, Question } from "./Questions.ts"
import {
	Cells,
	DataRow,
	RowsMoved,
	DataTable,
	FieldChange,
	FieldId,
	NewField,
	NewRow,
	NewTable,
	RowField,
	TableField_,
	RowOpen,
	RowCard,
	RowFound,
	ROW_CARDS_A_READ,
} from "./DataTables.ts"
import {
	Channel,
	ChannelField,
	ChannelListed,
	NewChannel,
	NewDirect,
	ThreadMine,
} from "./Channels.ts"
import { Inbox, NoticeState, NotifyChange, NotifySettings, SubjectType } from "./Notices.ts"
import {
	HomeType,
	ImportedMessage,
	Message,
	MessageField,
	Edge,
	MessageFound,
	PageFrom,
	PageWay,
	Replies,
	NewMessage,
	ProjectThread,
} from "./Messages.ts"
import {
	CANVAS_OPS,
	CanvasEdited,
	CanvasHome,
	CanvasOp,
	CanvasPasted,
	AgentEdit,
	CanvasVersion,
	HTML_LIMIT,
} from "./Designs.ts"
import { Person } from "./People.ts"
import { NewProject, Project, ProjectField, ProjectFilter, ProjectListed } from "./Projects.ts"
import {
	BodyDigest,
	BodyEdited,
	BodyOp,
	Doc,
	DocField,
	DocFilter,
	DocListed,
	DocVersion,
	NewDoc,
	TextEdit,
} from "./Docs.ts"
import { HUNKS_LIMIT, ProposedEdit, Suggestion } from "./Suggestions.ts"
import { ViewChange } from "./TableViews.ts"
import { RefusalNoted } from "./Refusals.ts"
import { Refused } from "./Refused.ts"
import { ItemName, NewWhiteboardItem, WhiteboardItem } from "./WhiteboardItems.ts"
import { WhiteboardChange, WhiteboardRead } from "./Whiteboards.ts"
import { Value } from "./Sql.ts"
import { PlaceInList } from "./IssuePlace.ts"
import {
	ImportedIssue,
	IssueToFile,
	Issue,
	IssueField,
	IssueFilter,
	SubIssue,
	IssueListed,
	IssueRef,
	IssueOrder,
	Status,
	IssueGroup,
} from "./Issues.ts"
import { RunFilter, RunsWaiting } from "./RunList.ts"
import { Change, Email, Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { BuiltInRule, RuleDoes, RulesShown } from "./BuiltInRules.ts"
import { RulePlace } from "./TriageOrder.ts"
import { NewTriageRule, TriageRulesShown } from "./TriageRules.ts"
import { NewSla, Sla } from "./Slas.ts"
import { StaleAfter, StaleDoes, StaleRule, StaleSet } from "./StaleRules.ts"
import { HookHeard } from "./HookEvents.ts"
import { PullCommentsRead } from "./PullComments.ts"
import { PullRequest, Review } from "./PullRequests.ts"
import { Backup } from "./Backup.ts"
import { WorkspaceSize } from "./WorkspaceSize.ts"

/**
 * What the screens ask the server, and what it answers. The server answers
 * each of these from the board; the screens call them through one typed
 * client. A command carries a `key` the caller makes up: sent again with the
 * same key, it runs once.
 */

const Key = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))
/**
 * A key a command took after pages were already sending it: a page from before a deploy sends
 * none, and the handler then keys that one send itself, so it runs as it did then, once for
 * each send.
 */
const KeyTakenLater = Schema.optional(Key)
const Take = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))
const page = <S extends Schema.Top>(entry: S) =>
	Schema.Struct({ entries: Schema.Array(entry), cursor: Schema.NullOr(Schema.String) })

export class Me extends Rpc.make("Me", {
	success: Schema.Struct({
		email: Schema.String,
		/** Null for someone signed in who has not joined yet. */
		name: Schema.NullOr(Schema.String),
		/** The letters before an issue's number. */
		prefix: Schema.String,
		/** Whether they may join: false for someone signed in who hasn't been invited. */
		mayJoin: Schema.Boolean,
		/** Nobody has joined yet: whoever joins first claims the workspace and picks its prefix. */
		claiming: Schema.Boolean,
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

/** The caller's own bots that live in Kira, newest first. */
export class HostedBots extends Rpc.make("HostedBots", {
	success: Schema.Array(HostedBot),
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
})
export type BotTemplateWhole = typeof BotTemplateWhole.Type

/** The bots teammates offer as templates: each with what a copy of it starts with. */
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

/** The workspace's skills: how a job is done, for any bot. Drafts first, then by name. */
export class SkillList extends Rpc.make("SkillList", {
	payload: { archived: Schema.Boolean },
	success: Schema.Array(SkillLine),
	error: Refused,
}) {}

/** One skill whole, with its history. */
export class SkillGet extends Rpc.make("SkillGet", {
	payload: { id: Id },
	success: Schema.Struct({ skill: Skill, history: Schema.Array(Change) }),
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

/** What a copy of a teammate's bot is: the bot, and what did not come with it, each said. */
export const HostedBotCopied = Schema.Struct({ bot: HostedBot, left: Schema.Array(Schema.String) })
export type HostedBotCopied = typeof HostedBotCopied.Type

/**
 * Copies a bot a teammate offers: the bot, its tasks and its watches, in one change that makes
 * all of it or none. Only a member, on a screen, where this workspace has a host.
 */
export class HostedBotCopy extends Rpc.make("HostedBotCopy", {
	payload: { from: BotId, id: BotId, zone: Schema.String },
	success: HostedBotCopied,
	error: Refused,
}) {}

/** Makes a bot that lives in Kira. Only a member, on a screen, where this workspace has a host. */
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
 * Retires a bot that lives in Kira: its access ends, and its person can give it back. Only its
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

/** What its bot made or changed in Kira from one of the caller's chats, as its cards show it. */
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

/** Asks for a chat's run again, after the host wouldn't start it. */
export class BotChatRetry extends Rpc.make("BotChatRetry", {
	payload: { id: ChatId },
	error: Refused,
}) {}

/** What one of the caller's bots does on its own, on a schedule, soonest first. */
export class BotTasks extends Rpc.make("BotTasks", {
	payload: { bot: BotId },
	success: Schema.Array(BotTask),
	error: Refused,
}) {}

/** Sets one of the caller's bots a task. */
export class BotTaskAdd extends Rpc.make("BotTaskAdd", {
	payload: { task: NewBotTask },
	success: BotTask,
	error: Refused,
}) {}

/** Changes a task's words or schedule, or pauses it. */
export class BotTaskEdit extends Rpc.make("BotTaskEdit", {
	payload: { id: TaskId, edit: BotTaskChanges },
	success: BotTask,
	error: Refused,
}) {}

/** Runs a task now: a chat starts with its words, and its person hears the answer in their inbox. */
export class BotTaskRun extends Rpc.make("BotTaskRun", {
	payload: { id: TaskId },
	success: BotTask,
	error: Refused,
}) {}

/** The latest times a task ran, newest first. */
export class BotTaskRuns extends Rpc.make("BotTaskRuns", {
	payload: { id: TaskId },
	success: Schema.Array(TaskRun),
	error: Refused,
}) {}

/** Takes a task away; the chats it started stay. */
export class BotTaskRemove extends Rpc.make("BotTaskRemove", {
	payload: { id: TaskId },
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
export const BotNotesListed = Schema.Struct({
	notes: Schema.Array(NoteLine),
	/** the old memory doc holds words that were not moved into a note (they are too long to be one) */
	unmoved: Schema.Boolean,
})
export class BotNotes extends Rpc.make("BotNotes", {
	payload: { bot: BotId },
	success: BotNotesListed,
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

export class IssueList extends Rpc.make("IssueList", {
	payload: {
		filter: IssueFilter,
		order: Schema.optional(IssueOrder),
		group: Schema.optional(IssueGroup),
		after: Schema.optional(Schema.String),
		take: Take,
	},
	success: page(IssueListed),
	error: Refused,
}) {}

/** Where an issue stands in a list, how many the list holds, and the issues around it. */
export class IssuePlace extends Rpc.make("IssuePlace", {
	payload: {
		number: Schema.Int,
		filter: IssueFilter,
		order: Schema.optional(IssueOrder),
		group: Schema.optional(IssueGroup),
		/** a board's statuses, as its columns stand */
		columns: Schema.optional(Schema.Array(Status)),
	},
	success: PlaceInList,
	error: Refused,
}) {}

export class IssueCounts extends Rpc.make("IssueCounts", {
	payload: { filter: IssueFilter },
	success: Schema.Record(Schema.String, Schema.Int),
	error: Refused,
}) {}

/** Where the work on an issue given to a bot stands: null where no bot works on it in a chat. */
export class IssueDelegation extends Rpc.make("IssueDelegation", {
	payload: { id: Id },
	success: Schema.NullOr(DelegationState),
	error: Refused,
}) {}

export class IssueGet extends Rpc.make("IssueGet", {
	payload: { number: Schema.Int },
	success: Schema.Struct({
		issue: Issue,
		history: Schema.Array(Change),
		/** The fields whose current words an untrusted bot wrote; "created" is what it was filed with. */
		outside: Schema.Array(Schema.String),
		/** what this issue duplicates, and what duplicates it */
		original: Schema.NullOr(IssueRef),
		duplicates: Schema.Array(IssueRef),
		/** what this issue is a sub-issue of, and its own sub-issues */
		parent: Schema.NullOr(IssueRef),
		subIssues: Schema.Array(SubIssue),
		/** the links it is an end of, on and off: history names the other end through them */
		links: Schema.Array(LinkShown),
		/** the pull requests that say they fix it, as the code host told of them; their titles are outside text */
		pullRequests: Schema.Array(PullRequest).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** what files it again, where it repeats */
		repeats: Schema.NullOr(Repeating).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

export class IssueFile extends Rpc.make("IssueFile", {
	payload: { issue: IssueToFile, key: Key },
	success: Issue,
	error: Refused,
}) {}

/** Files a copy of an issue: see `issues.copy`. `id` is the copy's, chosen by the caller. */
export class IssueCopy extends Rpc.make("IssueCopy", {
	payload: { from: Id, id: Id, key: Key },
	success: Issue,
	error: Refused,
}) {}

/** Puts an issue before another in the manual order everyone shares; null `before`: last. */
export class IssueReorder extends Rpc.make("IssueReorder", {
	payload: {
		id: Id,
		before: Schema.NullOr(Id),
		/** An issue: put among its sub-issues, in their own order, instead of among all. */
		under: Schema.optional(Id),
		key: Key,
	},
	success: Issue,
	error: Refused,
}) {}

export class IssueImport extends Rpc.make("IssueImport", {
	payload: { issue: ImportedIssue, key: Key },
	success: Schema.Struct({ issue: Issue, added: Schema.Boolean }),
	error: Refused,
}) {}

/** Changes one field. `was` is what the screen showed: refused as Changed if it has moved on. */
export class IssueEdit extends Rpc.make("IssueEdit", {
	payload: { id: Id, field: IssueField, was: Value, to: Value, key: Key },
	success: Issue,
	error: Refused,
}) {}

export class ProjectList extends Rpc.make("ProjectList", {
	payload: { filter: ProjectFilter, after: Schema.optional(Schema.String), take: Take },
	success: page(ProjectListed),
	error: Refused,
}) {}

export class ProjectGet extends Rpc.make("ProjectGet", {
	payload: { id: Id },
	success: Schema.Struct({
		project: Project,
		history: Schema.Array(Change),
		/** The fields whose current words an untrusted bot wrote. */
		outside: Schema.Array(Schema.String),
		links: Schema.Array(LinkShown),
		/** what its repository's webhook is known to send; none without a repository, or from an older server */
		hook: Schema.optionalKey(HookHeard),
	}),
	error: Refused,
}) {}

export class ProjectCreate extends Rpc.make("ProjectCreate", {
	payload: { project: NewProject, key: Key },
	success: Project,
	error: Refused,
}) {}

export class ProjectEdit extends Rpc.make("ProjectEdit", {
	payload: { id: Id, field: ProjectField, was: Value, to: Value, key: Key },
	success: Project,
	error: Refused,
}) {}

export class IssuePurge extends Rpc.make("IssuePurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

export class ProjectPurge extends Rpc.make("ProjectPurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** Docs, oldest first: the whole tree, or one project's or one issue's. */
export class DocList extends Rpc.make("DocList", {
	payload: { filter: DocFilter },
	success: Schema.Array(DocListed),
	error: Refused,
}) {}

/** What a doc sits under: an issue, by its number, or another doc. */
export const DocUnder = Schema.Union([
	Schema.Struct({ type: Schema.Literal("issue"), number: Schema.Int, title: Schema.String }),
	Schema.Struct({ type: Schema.Literal("doc"), id: Id, title: Schema.String }),
])

/** A doc with its text, its history, and the versions of its text that are kept. */
export class DocGet extends Rpc.make("DocGet", {
	payload: { id: Id },
	success: Schema.Struct({
		doc: Doc,
		history: Schema.Array(Change),
		/** The fields whose current words an untrusted bot wrote: "body" for the text. */
		outside: Schema.Array(Schema.String),
		versions: Schema.Array(DocVersion),
		/** What it sits under, named so a page can link to it: null at the top, or when that is gone. */
		under: Schema.optionalKey(Schema.NullOr(DocUnder)),
	}),
	error: Refused,
}) {}

/** The text of one kept version of a doc: to read it, or to save it again as the doc's text. */
export class DocVersionGet extends Rpc.make("DocVersionGet", {
	payload: { id: Id, digest: BodyDigest },
	success: Schema.Struct({ text: Schema.String, by: Schema.String, at: Schema.Int }),
	error: Refused,
}) {}

/** Where a doc is linked from: what a doc's page lists under "Mentioned in". */
export const DocMentions = Schema.Struct({
	/** the issues whose description links to it, archived ones left out */
	issues: Schema.Array(IssueRef),
	/** the docs whose text links to it, those put away left out */
	docs: Schema.Array(DocListed),
	/** the newest messages that link to it, of those the reader may read */
	messages: Schema.Array(MessageFound),
})
export type DocMentions = typeof DocMentions.Type

/** Where a doc is linked from, asked by its page on its own: the doc does not wait for it. */
export class DocMentionedIn extends Rpc.make("DocMentionedIn", {
	payload: { id: Id },
	success: DocMentions,
	error: Refused,
}) {}

/** The latest edits of a doc's text, newest first: who, what each added and removed, and what undid it. */
export class DocEdits extends Rpc.make("DocEdits", {
	payload: { id: Id },
	success: Schema.Array(TextEdit),
	error: Refused,
}) {}

export class DocCreate extends Rpc.make("DocCreate", {
	payload: { doc: NewDoc, key: Key },
	success: Doc,
	error: Refused,
}) {}

/** Renames a doc, moves it (home), sets its project, or archives it. */
export class DocEdit extends Rpc.make("DocEdit", {
	payload: { id: Id, field: DocField, was: Value, to: Value, key: Key },
	success: Doc,
	error: Refused,
}) {}

/** Saves a doc's text whole. `was` is the digest of the text the writer loaded; Changed if it moved. */
export class DocSave extends Rpc.make("DocSave", {
	payload: {
		id: Id,
		was: BodyDigest,
		text: Schema.String,
		key: Key,
		/** a version brought back: a line of history of its own, whoever typed last */
		back: Schema.optional(Schema.Boolean),
	},
	success: Doc,
	error: Refused,
}) {}

/**
 * Changes a doc's body by ops, from a caller that held it at `since`, and answers what that
 * caller lacks; with no ops it only reads. At most 200 ops a call.
 */
export class DocBodyEdit extends Rpc.make("DocBodyEdit", {
	payload: {
		id: Id,
		since: Schema.Int,
		ops: Schema.Array(BodyOp).check(Schema.isMaxLength(200)),
		key: Key,
	},
	success: BodyEdited,
	error: Refused,
}) {}

/** What was suggested for a doc, the oldest first, with each hunk and how it was decided. */
export class DocSuggestions extends Rpc.make("DocSuggestions", {
	payload: { doc: Id },
	success: Schema.Array(Suggestion),
	error: Refused,
}) {}

/**
 * Holds changes to a doc's blocks for a person to take or leave, without making them: 1 to 60,
 * each of which must change something. Sent again with the same id, it answers the one there is.
 */
export class DocSuggest extends Rpc.make("DocSuggest", {
	payload: {
		id: Id,
		doc: Id,
		summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
		edits: Schema.Array(ProposedEdit).check(Schema.isMinLength(1), Schema.isMaxLength(HUNKS_LIMIT)),
	},
	success: Suggestion,
	error: Refused,
}) {}

/** Whoever made a suggestion takes back what is still open of it. */
export class SuggestionWithdraw extends Rpc.make("SuggestionWithdraw", {
	payload: { suggestion: Schema.String },
	success: Suggestion,
	error: Refused,
}) {}

/**
 * Takes one hunk of a suggestion into the doc, as the person's own edit. `force` applies it
 * over a block that no longer reads as it did when suggested. Only a person may.
 */
export class HunkAccept extends Rpc.make("HunkAccept", {
	payload: {
		suggestion: Schema.String,
		i: Schema.Int,
		force: Schema.optional(Schema.Boolean),
		key: Key,
	},
	success: Suggestion,
	error: Refused,
}) {}

/** Turns one hunk of a suggestion down. The doc is not changed. */
export class HunkReject extends Rpc.make("HunkReject", {
	payload: { suggestion: Schema.String, i: Schema.Int },
	success: Suggestion,
	error: Refused,
}) {}

/**
 * Changes a design file's canvas by ops and answers the pages and layers the caller lacks,
 * counting from the edit count it held (0: nothing); with no ops it only reads.
 */
export class DesignEdit extends Rpc.make("DesignEdit", {
	payload: {
		id: Id,
		since: Schema.Int,
		ops: Schema.Array(CanvasOp).check(Schema.isMaxLength(CANVAS_OPS)),
	},
	success: CanvasEdited,
	error: Refused,
}) {}

/** Draws HTML with inline styles onto a design's canvas, at the end of a page or a frame: a paste. */
export class DesignPaste extends Rpc.make("DesignPaste", {
	payload: {
		id: Id,
		home: CanvasHome,
		html: Schema.String.check(Schema.isMaxLength(HTML_LIMIT)),
		key: Key,
	},
	success: CanvasPasted,
	error: Refused,
}) {}

/** The edits bots made to a design's canvas that the caller hasn't marked seen, newest first. */
export class DesignAgentEdits extends Rpc.make("DesignAgentEdits", {
	payload: { id: Id },
	success: Schema.Array(AgentEdit),
	error: Refused,
}) {}

/**
 * The caller has looked over a design's bot edits up to `at`, the newest they were shown.
 * Personal state: no history, and it never moves back.
 */
export class DesignAgentEditsSeen extends Rpc.make("DesignAgentEditsSeen", {
	payload: { id: Id, at: Schema.Int },
	success: Schema.Void,
	error: Refused,
}) {}

/** The versions of a design file's canvas that can be shown again, newest first. */
export class DesignVersions extends Rpc.make("DesignVersions", {
	payload: { id: Id },
	success: Schema.Array(CanvasVersion),
	error: Refused,
}) {}

/** Shows an earlier version of a canvas again, as one undoable change. */
export class DesignRestore extends Rpc.make("DesignRestore", {
	payload: { id: Id, mark: Schema.Int, key: Key },
	error: Refused,
}) {}

/**
 * A whiteboard's shapes in paint order, and the count of its steps. With `since`, the count the
 * caller holds, it answers `same` and no shapes when nothing has changed.
 */
export class WhiteboardGet extends Rpc.make("WhiteboardGet", {
	payload: { id: Id, since: Schema.optional(Schema.Int) },
	success: WhiteboardRead,
	error: Refused,
}) {}

/**
 * Changes a whiteboard's shapes: every change of the call or none, once for its key. Answers
 * the count of its steps after.
 */
export class WhiteboardChanged extends Rpc.make("WhiteboardChange", {
	payload: { id: Id, changes: Schema.Array(WhiteboardChange), key: Key },
	success: Schema.Struct({ mark: Schema.Int }),
	error: Refused,
}) {}

/** The whiteboard library, the newest item first: shapes put aside to use again, on any whiteboard. */
export class WhiteboardItems extends Rpc.make("WhiteboardItems", {
	success: Schema.Array(WhiteboardItem),
	error: Refused,
}) {}

/** Adds an item to the library, once for its id. A person's. */
export class WhiteboardItemAdd extends Rpc.make("WhiteboardItemAdd", {
	payload: { item: NewWhiteboardItem },
	error: Refused,
}) {}

/** Gives an item of the library another name. A person's. */
export class WhiteboardItemRename extends Rpc.make("WhiteboardItemRename", {
	payload: { id: Id, name: ItemName },
	error: Refused,
}) {}

/** Takes an item out of the library, or puts it back. A person's. */
export class WhiteboardItemArchive extends Rpc.make("WhiteboardItemArchive", {
	payload: { id: Id, archived: Schema.Boolean },
	error: Refused,
}) {}

/**
 * A copy of a design file or a whiteboard under a new id: named "<name> copy", in the same place,
 * with what is drawn on it. Once for its key. Any member's.
 */
export class FileDuplicate extends Rpc.make("FileDuplicate", {
	payload: { id: Id, copy: Id, key: Key },
	success: Doc,
	error: Refused,
}) {}

export class DocPurge extends Rpc.make("DocPurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** Removes a doc its maker opened and left untouched; Changed when anything was done in it. */
export class DocDiscard extends Rpc.make("DocDiscard", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** Coding sessions, newest first: the caller's own, or everyone's with `filter.everyone`. */
export class CodeList extends Rpc.make("CodeList", {
	payload: { filter: CodeSessionFilter, after: Schema.optional(Schema.String), take: Take },
	success: page(CodeSessionListed),
	error: Refused,
}) {}

/** A session, with its history. Everyone in the workspace may read one; only its owner changes it. */
export class CodeGet extends Rpc.make("CodeGet", {
	payload: { id: Id },
	success: Schema.Struct({
		session: CodeSession,
		history: Schema.Array(Change),
		/** Who asked its bot for it in a message, and where; null if nobody did. */
		asked: Schema.NullOr(Asked),
		/** The messages that name it, newest first: where it was talked about. The newest twenty. */
		discussed: Schema.Array(MessageFound),
		/** The issue it works on, as it stands; null if none, or once that issue is purged. */
		issue: Schema.NullOr(IssueRef).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** The pull requests from its branch, as the code host told of them; their titles are outside text. */
		pullRequests: Schema.Array(PullRequest).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** What it changed in its worktree on its machine, as the machine last said; null on the host, and before. */
		work: Schema.NullOr(SessionWork).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** What is kept of what its terminal on a machine showed: how much, and when; null when nothing is. */
		shown: Schema.NullOr(SessionShown).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/**
		 * What its model requests cost so far, as the agent service priced them; not known on a machine.
		 * For everyone who can open it: the money is the workspace's. Null from a server that does not say yet.
		 */
		cost: Schema.NullOr(Cost).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** The terminals it has on its machine besides its agent's; left out by a Kira before them. */
		terminals: Schema.optionalKey(Schema.Array(SessionTerminal)),
		/** Whether it may be carried on where its agent left it on its machine; left out by a Kira before that, and on the host. */
		carry: Schema.optionalKey(CarryShown),
		/** Not started because its person already has all their runs going: it waits for one to end. */
		waitsForSlot: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** Its fields stamped outside: "created" when what it was started with held words from outside. */
		outside: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	error: Refused,
}) {}

/**
 * The open pull requests on the workspace's repositories, newest first, with
 * the issues each says it fixes and its checks: what waits on a person.
 * Everyone in the workspace may read them. Their titles are outside text.
 */
export class CodeReviews extends Rpc.make("CodeReviews", {
	success: Schema.Struct({
		open: Schema.Array(Review),
		/** How many pull requests the code host has told of here, open or not: none until its hook is set up. */
		seen: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
	error: Refused,
}) {}

/** A session's changes as people left them: the comments on its lines, and the files the reader looked at. */
export class CodeNotes extends Rpc.make("CodeNotes", {
	payload: { session: Id },
	success: NotesOnCode,
	error: Refused,
}) {}

/**
 * What people and bots wrote on a session's pull requests at the code host, oldest first, and
 * whether Kira sent the session all it may by itself today. Every word is from outside.
 */
export class CodePullComments extends Rpc.make("CodePullComments", {
	payload: { session: Id },
	success: PullCommentsRead,
	error: Refused,
}) {}

/**
 * Asks for a review of a hosted session's changes: a second session, the caller's own, whose agent
 * reads them and leaves its findings as comments. `review` is the new session's id.
 */
export class CodeReviewAsk extends Rpc.make("CodeReviewAsk", {
	payload: { session: Id, review: Id, key: Key },
	success: CodeSession,
	error: Refused,
}) {}

/** Writes a comment on lines of a file a hosted session changed. It waits here until it is sent. */
export class CodeCommentAdd extends Rpc.make("CodeCommentAdd", {
	payload: { comment: NewCodeComment, key: Key },
	success: CodeComment,
	error: Refused,
}) {}

/** Changes a comment's words, deletes it (archives it), or brings it back. */
export class CodeCommentEdit extends Rpc.make("CodeCommentEdit", {
	payload: { id: Id, field: CodeCommentField, was: Value, to: Value, key: Key },
	success: CodeComment,
	error: Refused,
}) {}

/** The caller looked at this version of a file; with no mark, they are to look at it again. */
export class CodeViewed extends Rpc.make("CodeViewed", {
	payload: {
		session: Id,
		path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
		mark: Schema.NullOr(ViewedMark),
	},
	success: Schema.Void,
	error: Refused,
}) {}

/**
 * Starts a session on the agents' host. The server then asks the host for its
 * run and records what it answered. Refused in words when this workspace has
 * no host set up: nothing is started then.
 */
export class CodeHost extends Rpc.make("CodeHost", {
	payload: {
		session: NewHostedSession,
		key: Key,
		/** The message it is started from, if one: a standing message, which then shows the session under it. */
		askedIn: Schema.optional(Id),
	},
	success: CodeSession,
	error: Refused,
}) {}

/** Starts a hosted session's run again after the host did not start it. Only its owner. */
export class CodeRetry extends Rpc.make("CodeRetry", {
	payload: { id: Id, key: Key },
	success: CodeSession,
	error: Refused,
}) {}

/**
 * Starts a session in a terminal on one of the caller's own machines. A
 * person's to do, never a bot's. The machine then starts its terminal.
 */
export class CodeStart extends Rpc.make("CodeStart", {
	payload: {
		session: NewCodeSession,
		key: Key,
		/** The message it is started from, if one: a standing message, which then shows the session under it. */
		askedIn: Schema.optional(Id),
	},
	success: CodeSession,
	error: Refused,
}) {}

/**
 * How to reach a session's terminal: anyone in the workspace may watch, and
 * `steer` says whether the caller may type. The only way to a terminal.
 */
export class CodeTerminal extends Rpc.make("CodeTerminal", {
	payload: { id: Id },
	success: CodeTerminalReach,
	error: Refused,
}) {}

/** Renames, moves, archives or restores one of the caller's sessions. */
export class CodeEdit extends Rpc.make("CodeEdit", {
	payload: { id: Id, field: CodeSessionField, was: Value, to: Value, key: Key },
	success: CodeSession,
	error: Refused,
}) {}

/** Puts back one change, by its number in a record's history. */
/**
 * Puts back a group of changes that still stand, the newest first: what one
 * caller made in a window (through one door, if given), or what an earlier
 * group undo put back. People only.
 */
export class GroupUndo extends Rpc.make("GroupUndo", {
	payload: { group: UndoGroup, key: Key },
	success: UndoRun,
	error: Refused,
}) {}

/** Every import, the latest first: its state, progress and what it offered. People only. */
export class ImportList extends Rpc.make("ImportList", {
	success: Schema.Array(Import),
	error: Refused,
}) {}

/** Matches the source's people and ticks in private parts; then the import runs. People only. */
export class ImportConfirm extends Rpc.make("ImportConfirm", {
	payload: { id: Id, people: PeopleMatches, ticked: Schema.Array(Schema.String) },
	success: Import,
	error: Refused,
}) {}

/** Stops an import at its next step; what it brought in stays. People only. */
export class ImportStop extends Rpc.make("ImportStop", {
	payload: { id: Id },
	success: Import,
	error: Refused,
}) {}

/** The lines a group undo would take, oldest first, each with its home. People only. */
export class GroupChanges extends Rpc.make("GroupChanges", {
	payload: { group: UndoGroup },
	success: Schema.Array(SessionLine),
	error: Refused,
}) {}

/** What a group undo would do, line by line, without doing it. People only. */
export class GroupUndoPlan extends Rpc.make("GroupUndoPlan", {
	payload: { group: UndoGroup },
	success: UndoRun,
	error: Refused,
}) {}

const RecordType = Schema.Literals(["issue", "project"])

/** Sets an issue or a project back to how it was just after one of its changes. People only. */
export class GoBack extends Rpc.make("GoBack", {
	payload: { type: RecordType, id: Id, seq: Schema.Int, key: Key },
	success: Schema.Array(GoBackLine),
	error: Refused,
}) {}

/** What going back would do, field by field, without doing it. People only. */
export class GoBackPlan extends Rpc.make("GoBackPlan", {
	payload: { type: RecordType, id: Id, seq: Schema.Int },
	success: Schema.Array(GoBackLine),
	error: Refused,
}) {}

/** What an undo touched. `left`: the blocks of a doc it left as they are, changed by someone since. */
export const Undone = Schema.Struct({
	type: Schema.String,
	record: Schema.String,
	left: Schema.optional(Schema.Int),
	/**
	 * The line of history the undo wrote, when it wrote one: undoing that line is a redo. A board
	 * from before, or an undo written as many lines, leaves it out.
	 */
	line: Schema.optional(Schema.Int),
})

export class Undo extends Rpc.make("Undo", {
	payload: { seq: Schema.Int, key: Key },
	success: Undone,
	error: Refused,
}) {}

/**
 * What undo keeps to when it is asked for inside one thing: a doc is a design or a whiteboard too,
 * a table is its rows, columns and views with it, and a row is that one alone.
 */
export const UndoInside = Schema.Struct({ type: Schema.Literals(["doc", "table", "row"]), id: Id })

/**
 * Ctrl+Z: puts back the person's own latest change, made on a screen since
 * `since` (when the page opened), that nothing has put back yet. With `inside`, the latest they
 * made to that one thing, never one made elsewhere. People only.
 */
export class UndoLast extends Rpc.make("UndoLast", {
	payload: { since: Schema.Int, inside: Schema.optional(UndoInside), key: Key },
	success: Undone,
	error: Refused,
}) {}

/** How much the workspace's database holds. */
export class WorkspaceSizeGet extends Rpc.make("WorkspaceSizeGet", {
	success: WorkspaceSize,
	error: Refused,
}) {}

/** Everything the workspace holds, as one value to keep somewhere safe. Only a person may take it. */
export class BackupTake extends Rpc.make("BackupTake", { success: Backup, error: Refused }) {}

/**
 * Puts a backup into a workspace that holds nothing yet: how a workspace is
 * moved, and how one is brought back. Refused once anything is here.
 */
export class BackupRestore extends Rpc.make("BackupRestore", {
	payload: { backup: Backup },
	error: Refused,
}) {}

/** An automation a search found by its name. */
export const AutomationFound = Schema.Struct({
	id: Id,
	title: Schema.String,
	archived: Schema.Boolean,
})
export type AutomationFound = typeof AutomationFound.Type

/** A doc a search found, with the line of its text that holds the words, when one does. */
export const DocFound = Schema.Struct({
	...DocListed.fields,
	line: Schema.optional(Schema.String),
})
export type DocFound = typeof DocFound.Type

/**
 * What one search over issues, projects, docs, messages, table rows and automations found: at
 * most `take` of each kind. An issue's number ("KIR-12") puts that issue first. Rows and
 * automations are empty from a board before they were searched.
 */
export const Found = Schema.Struct({
	issues: Schema.Array(IssueListed),
	projects: Schema.Array(ProjectListed),
	docs: Schema.Array(DocFound),
	messages: Schema.Array(MessageFound),
	rows: Schema.Array(RowFound).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	automations: Schema.Array(AutomationFound).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
})
export type Found = typeof Found.Type

export class Search extends Rpc.make("Search", {
	payload: {
		text: Schema.String.check(Schema.isMaxLength(200)),
		take: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
		/** only what was said in this channel (or direct conversation): search inside it */
		channel: Schema.optional(Id),
	},
	success: Found,
	error: Refused,
}) {}

/** The files on the messages of a channel or a direct conversation, newest first. Whoever may read it. */
export class ChannelFiles extends Rpc.make("ChannelFiles", {
	payload: { id: Id },
	success: Schema.Array(File),
	error: Refused,
}) {}

/**
 * Moves the caller's read position in a channel back to just before a message, so it and what
 * came after read as new again. Personal state: no history. Answers how many are new to them.
 */
export class ChannelUnseen extends Rpc.make("ChannelUnseen", {
	payload: { id: Id, message: Id },
	success: Schema.Struct({ unread: Schema.Int }),
	error: Refused,
}) {}

/** The messages pinned in a channel or direct conversation, the newest pin first. Whoever may read it. */
export class ChannelPins extends Rpc.make("ChannelPins", {
	payload: { id: Id },
	success: Schema.Array(PinnedMessage),
	error: Refused,
}) {}

/** Pins a message to its channel, or takes its pin off. Anyone in the channel; it is undone like any change. */
export class PinSet extends Rpc.make("PinSet", {
	payload: { message: Id, on: Schema.Boolean, key: Key },
	/** whether the message is pinned now */
	success: Schema.Struct({ pinned: Schema.Boolean }),
	error: Refused,
}) {}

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

/** Everything one of the caller's bots did, newest first: its runs, changes, refusals and asks. */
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

/** Invites an address: its person becomes a member when they first sign in, within 7 days. */
export class PersonInvite extends Rpc.make("PersonInvite", {
	payload: { email: Schema.String },
	success: Person,
	error: Refused,
}) {}

/** Takes an invitation back before its person has signed in. */
export class PersonWithdraw extends Rpc.make("PersonWithdraw", {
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
	payload: { id: Id, yes: Schema.Boolean },
	success: Approval,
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

/** The channels, by name, each with how much is new to the caller. */
export class Channels extends Rpc.make("Channels", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(ChannelListed),
	error: Refused,
}) {}

/** The projects whose thread holds a message, latest talk first: what Chat lists beside the channels. */
export class ProjectThreads extends Rpc.make("ProjectThreads", {
	success: Schema.Array(ProjectThread),
	error: Refused,
}) {}

/** A channel, with its history. What is said in it is its `Thread`. */
export class ChannelGet extends Rpc.make("ChannelGet", {
	payload: { id: Id },
	success: Schema.Struct({ channel: Channel, history: Schema.Array(Change) }),
	error: Refused,
}) {}

/**
 * Starts a direct conversation with the people named, or opens the one they have: one for each
 * set of people, fixed when it starts. A person's alone; only its members read it.
 */
export class DirectStart extends Rpc.make("DirectStart", {
	payload: { direct: NewDirect, key: Key },
	success: Channel,
	error: Refused,
}) {}

/** Makes a channel. A person's alone. */
export class ChannelCreate extends Rpc.make("ChannelCreate", {
	payload: { channel: NewChannel, key: Key },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say every channel is open to
 * everyone; one asked for as private is never made open in its stead. Kept so a page or an agent
 * from before is answered. A person's alone.
 */
export class PrivateChannelCreate extends Rpc.make("PrivateChannelCreate", {
	payload: { channel: NewChannel, key: Key },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say channels are open to everyone
 * (a direct conversation's people are fixed). Kept so a page or an agent from before is answered.
 */
export class ChannelMemberAdd extends Rpc.make("ChannelMemberAdd", {
	payload: { id: Id, person: Schema.String, key: KeyTakenLater },
	success: Channel,
	error: Refused,
}) {}

/**
 * From before every channel was open: refused, with words that say channels are open to everyone
 * (a direct conversation keeps its people). Kept so a page or an agent from before is answered.
 */
export class ChannelLeave extends Rpc.make("ChannelLeave", {
	payload: { id: Id, key: KeyTakenLater },
	success: Schema.Void,
	error: Refused,
}) {}

/** The workspace's labels by name; archived ones too when asked. */
export class Labels extends Rpc.make("Labels", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(Label),
	error: Refused,
}) {}

/** Makes a label. A person's alone: a bot puts labels on issues, it makes none. */
export class LabelCreate extends Rpc.make("LabelCreate", {
	payload: { label: NewLabel, key: Key },
	success: Label,
	error: Refused,
}) {}

/** Renames or recolours a label, or archives or restores it. A person's alone. */
export class LabelEdit extends Rpc.make("LabelEdit", {
	payload: {
		id: Id,
		field: LabelField,
		was: Schema.Union([Schema.String, Schema.Boolean]),
		to: Schema.Union([Schema.String, Schema.Boolean]),
		key: Key,
	},
	success: Label,
	error: Refused,
}) {}

/**
 * A project's live milestones in the order it keeps them, each with how far along it is; every
 * project's when none is named.
 */
export class Milestones extends Rpc.make("Milestones", {
	payload: { project: Schema.optional(Id) },
	success: Schema.Array(MilestoneListed),
	error: Refused,
}) {}

/** Makes a milestone, last among its project's. */
export class MilestoneCreate extends Rpc.make("MilestoneCreate", {
	payload: { milestone: NewMilestone, key: Key },
	success: Milestone,
	error: Refused,
}) {}

/** Renames a milestone, moves its day or its place, or deletes it (archives) or brings it back. */
export class MilestoneEdit extends Rpc.make("MilestoneEdit", {
	payload: {
		id: Id,
		field: MilestoneField,
		was: Value,
		to: Value,
		key: Key,
	},
	success: Milestone,
	error: Refused,
}) {}

/** Renames or describes a channel, or archives or restores it. A person's alone. */
export class ChannelEdit extends Rpc.make("ChannelEdit", {
	payload: { id: Id, field: ChannelField, was: Value, to: Value, key: Key },
	success: Channel,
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
	payload: { connection: NewConnection, key: Key },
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

/** Mutes a channel for the caller, or stops: muted, it tells them only of a mention. Personal state. */
export class ChannelMute extends Rpc.make("ChannelMute", {
	payload: { id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** The live channels that name a project: what its page lists beside its own thread. */
export class ProjectChannels extends Rpc.make("ProjectChannels", {
	payload: { project: Id },
	success: Schema.Array(Channel),
	error: Refused,
}) {}

/** The channel threads the caller follows, latest talk first, each with what is new to them. */
export class ThreadsMine extends Rpc.make("ThreadsMine", {
	success: Schema.Array(ThreadMine),
	error: Refused,
}) {}

/** The caller has seen a channel thread's replies up to now. Personal state: no history. */
export class ThreadReplySeen extends Rpc.make("ThreadReplySeen", {
	payload: { top: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Erases an archived channel and everything said in it. A person's alone. */
export class ChannelPurge extends Rpc.make("ChannelPurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** What the caller starred, in the order they starred it. */
export class Stars extends Rpc.make("Stars", {
	success: StarredList,
	error: Refused,
}) {}

/** Stars a record for the caller, or takes the star off. Personal state: no history. */
export class StarSet extends Rpc.make("StarSet", {
	payload: { type: StarType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** The caller's saved views and the workspace's shared ones, oldest first. */
export class Views extends Rpc.make("Views", {
	success: Schema.Array(View),
	error: Refused,
}) {}

/** Saves a view for the caller. Personal state: no history. Sent again, it changes nothing. */
export class ViewSave extends Rpc.make("ViewSave", {
	payload: { view: NewView },
	success: Schema.Void,
	error: Refused,
}) {}

/** Renames one of the caller's views. Someone else's answers NotFound. */
export class ViewRename extends Rpc.make("ViewRename", {
	payload: { id: Id, name: Title },
	success: Schema.Void,
	error: Refused,
}) {}

/** Deletes one of the caller's views. Someone else's answers NotFound. */
export class ViewDelete extends Rpc.make("ViewDelete", {
	payload: { id: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Shares one of the caller's views with the workspace, or takes it back. Only its owner. */
export class ViewShare extends Rpc.make("ViewShare", {
	payload: { id: Id, shared: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/**
 * Changes what a view shows, from `was` to `now`: the caller's own, or a shared one, whose change
 * is a line of history anyone can undo.
 */
export class ViewEdit extends Rpc.make("ViewEdit", {
	payload: { id: Id, field: ViewField, was: Value, now: Value, key: Key },
	success: Schema.Void,
	error: Refused,
}) {}

/** The workspace's issue templates, oldest first: a short list to start an issue from. */
export class IssueTemplates extends Rpc.make("IssueTemplates", {
	success: Schema.Array(IssueTemplate),
	error: Refused,
}) {}

/** Keeps an issue template for the workspace: a line of history. Sent again, it changes nothing. */
export class IssueTemplateSave extends Rpc.make("IssueTemplateSave", {
	payload: { template: NewIssueTemplate, key: Key },
	success: Schema.Void,
	error: Refused,
}) {}

/** Removes an issue template (or brings a removed one back): any member's, a line of history. */
export class IssueTemplateArchive extends Rpc.make("IssueTemplateArchive", {
	payload: { id: Id, archived: Schema.Boolean, key: Key },
	success: Schema.Void,
	error: Refused,
}) {}

/** Error groups in one state, the most lately seen first: the open ones by default. */
export class ErrorList extends Rpc.make("ErrorList", {
	payload: { state: Schema.optional(ErrorState) },
	success: Schema.Array(ErrorListed),
	error: Refused,
}) {}

/** One error group, with its samples (outside text, scrubbed) and its counts by release. */
export class ErrorGet extends Rpc.make("ErrorGet", {
	payload: { id: Id },
	success: Schema.Struct({
		group: ErrorGroup,
		samples: Schema.Array(ErrorSample),
		/** each with the deploy its release was, by number, when Kira saw it serve */
		counts: Schema.Array(
			Schema.Struct({
				...ReleaseCount.fields,
				// an answer from a server not yet on this version has none
				deploy: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
			}),
		),
		/** the issue the board filed for it, while it stands; none from a server before it */
		issue: Schema.NullOr(
			Schema.Struct({ number: Schema.Int, title: Schema.String, status: Schema.String }),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

/** Assigns an error group, puts it in a project, resolves, ignores or opens it, or archives it. */
export class ErrorEdit extends Rpc.make("ErrorEdit", {
	payload: { id: Id, field: ErrorField, was: Value, to: Value, key: Key },
	success: ErrorGroup,
	error: Refused,
}) {}

/**
 * Says an issue is the one filed for an error group: Kira watches its fix, and resolves the group once
 * it holds. A group keeps one open issue, so one that has it is refused.
 */
export class ErrorLink extends Rpc.make("ErrorLink", {
	payload: { id: Id, issue: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** The workspace's dashboards, newest first; archived ones when asked for. */
export class DashboardList extends Rpc.make("DashboardList", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(Dashboard),
	error: Refused,
}) {}

/** One dashboard, each chart with what its question answers now, and its history. */
export class DashboardGet extends Rpc.make("DashboardGet", {
	payload: { id: Id },
	success: Schema.Struct({
		dashboard: Dashboard,
		charts: Schema.Array(ChartAnswered),
		history: Schema.Array(Change),
	}),
	error: Refused,
}) {}

/** Makes a dashboard. People only. */
export class DashboardCreate extends Rpc.make("DashboardCreate", {
	payload: { dashboard: NewDashboard, key: Key },
	success: Dashboard,
	error: Refused,
}) {}

/** Renames a dashboard, changes its description or its charts (set whole), or archives it. People only. */
export class DashboardEdit extends Rpc.make("DashboardEdit", {
	payload: { id: Id, field: DashboardField, was: Value, to: Value, key: Key },
	success: Dashboard,
	error: Refused,
}) {}

/** Each automation not archived at a glance: its bot, last run, next run and what it spent today. */
export class AutomationGlances extends Rpc.make("AutomationGlances", {
	/** the archived ones' glances, in place of the others' */
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(AutomationGlance),
	error: Refused,
}) {}

/** The workspace's automations, newest first; archived ones when asked for. */
export class AutomationList extends Rpc.make("AutomationList", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(Automation),
	error: Refused,
}) {}

/** One outward step of a version: what the turn-on screen shows, and its policy now. */
export const OutwardStep = Schema.Struct({
	step: Schema.String,
	kind: Schema.String,
	/** every input fixed: turning it on is the yes for every run */
	fixed: Schema.Boolean,
})

/** One automation: its newest versions, the newest's outward steps, its policies, its history. */
export class AutomationGet extends Rpc.make("AutomationGet", {
	payload: { id: Id },
	success: Schema.Struct({
		automation: Automation,
		versions: Schema.Array(AutomationVersion),
		outward: Schema.Array(OutwardStep),
		policies: Policies,
		history: Schema.Array(Change),
		/** its newest runs */
		runs: Schema.Array(AutomationRun).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** what became of its newest triggers, kept thirty days */
		triggers: Schema.Array(TriggerKept).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the newest version's queue: how many records it matches now that it never matched; null with no queue */
		queueMatching: Schema.NullOr(Schema.Int).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** why it is off, when it turned itself off: what it told its person; null otherwise */
		offWhy: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** when its host was found not to know it, and Kira made it there again; null if never */
		remadeAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/**
		 * the person it acts and spends as, by email, whoever runs it; null in an answer from
		 * before this was sent
		 */
		runsAs: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the person its newest version would, turned on as it is; null as above */
		draftRunsAs: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** cents its runs made since the first of this month, UTC, have spent */
		spentMonth: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
	error: Refused,
}) {}

/** The automations that are on and are for a record: run by hand on it, or watching it. */
export class AutomationsHere extends Rpc.make("AutomationsHere", {
	payload: { on: RunOn, record: Id },
	success: AutomationsOnRecord,
	error: Refused,
}) {}

/**
 * Makes an issue repeat: an automation that files it again, made and turned on by the person who
 * asks. The ids are the caller's, so sending it again makes nothing twice.
 */
export class IssueRepeat extends Rpc.make("IssueRepeat", {
	payload: { issue: Id, automation: Id, bot: BotId, repeat: Repeat, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Runs an automation that is on, now, by hand; the run is for the caller. The key makes a retry one run. */
export class AutomationRunNow extends Rpc.make("AutomationRunNow", {
	payload: {
		id: Id,
		key: Key,
		/** A dry run, by a person: outward steps say what they would have sent. */
		dry: Schema.optional(Schema.Boolean),
		/** A version that is not live, run dry, by a person: a draft tried before it is turned on. */
		version: Schema.optional(Schema.Int),
		/**
		 * A test of that version, by a person: a dry run from its start that stops after this step.
		 * One at a time for an automation.
		 */
		step: Schema.optional(Schema.String),
		/** The record it is run on, for one whose trigger takes one: its run is given it. */
		record: Schema.optional(Id),
	},
	success: Admitted,
	error: Refused,
}) {}

/**
 * Runs a failed run again from the step that failed, by a person: the new run's id. Refused while the
 * automation is off, has a run going, or automations are paused.
 */
export class AutomationRunRetry extends Rpc.make("AutomationRunRetry", {
	payload: { was: Schema.String, key: Key },
	success: Schema.Struct({ run: Schema.String }),
	error: Refused,
}) {}

/** One run, whatever its age, with what it started with. */
export class AutomationRunGet extends Rpc.make("AutomationRunGet", {
	payload: { run: Schema.String },
	success: RunRead,
	error: Refused,
}) {}

/**
 * Runs an ended run's delivery again from the start, by a person: a new run of the live version, with
 * what the old one was given or with `input` in its place. Refused while the automation is off, or
 * automations are paused.
 */
export class AutomationRunAgain extends Rpc.make("AutomationRunAgain", {
	payload: {
		was: Schema.String,
		/**
		 * JSON, in place of what it was given; a ‹secret› left where one was hidden is put back.
		 * Twice what a delivery may weigh: laid out to be read, it is longer than it came.
		 */
		input: Schema.optional(Schema.String.check(Schema.isMaxLength(AUTOMATION_HOOK_MOST * 2))),
		key: Key,
	},
	success: Admitted,
	error: Refused,
}) {}

/** Every automation's runs going, then the newest ended: the workspace's runs list. */
/** Runs a filter keeps, a page at a time: those going first, then the ended ones, the newest first. */
export class AutomationRunList extends Rpc.make("AutomationRunList", {
	payload: { filter: RunFilter, take: Take, after: Schema.optional(Schema.String) },
	success: page(RunListed),
	error: Refused,
}) {}

/** How many runs wait at a step for the reader's own yes. */
export class AutomationRunsWaiting extends Rpc.make("AutomationRunsWaiting", {
	payload: {},
	success: RunsWaiting,
	error: Refused,
}) {}

/** The start of that list in one answer: what a page from before it had pages still asks for. */
export class AutomationRunsListed extends Rpc.make("AutomationRunsListed", {
	payload: {},
	success: Schema.Array(RunListed),
	error: Refused,
}) {}

/** A run's steps as Checkfu ran them, read through Kira: a person's read alone. */
export class AutomationRunTrace extends Rpc.make("AutomationRunTrace", {
	payload: { run: Schema.String },
	success: Schema.Struct({
		steps: Schema.Array(TraceStep),
		/** what the run started with, shown as an output is; null with none, or from before this was sent */
		started: Schema.NullOr(Schema.Json).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

/** A person stops a run: queued, it ends now; going, it is cancelled and ends stopped. */
export class AutomationRunStop extends Rpc.make("AutomationRunStop", {
	payload: { run: Schema.String, key: Key },
	success: Schema.Struct({}),
	error: Refused,
}) {}

/** Makes an automation, off and with no draft. A person or a bot. */
export class AutomationCreate extends Rpc.make("AutomationCreate", {
	payload: { automation: NewAutomation, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Renames an automation, describes it, names its project, or archives it (which turns it off). */
export class AutomationEdit extends Rpc.make("AutomationEdit", {
	payload: { id: Id, field: AutomationField, was: Value, to: Value, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Saves a new draft from the version the writer read. A bot may; nothing live changes. */
export class AutomationSaveDraft extends Rpc.make("AutomationSaveDraft", {
	payload: { id: Id, was: Schema.Int, definition: Definition, key: Key },
	success: DraftSaved,
	error: Refused,
}) {}

/** Turns on the newest version as the person was shown it, with a policy per outward step. People only. */
export class AutomationTurnOn extends Rpc.make("AutomationTurnOn", {
	payload: {
		id: Id,
		was: Schema.Int,
		digest: Schema.String,
		policies: Policies,
		key: Key,
		/** A queue: work what it matches already too, or only new matches. Unsaid, it works them up to the waiting cap's worth. */
		backlog: Schema.optional(Backlog),
		/** a bot of the person's own, for a version that runs as someone else: it runs as them then */
		as: Schema.optional(Schema.String),
	},
	success: Automation,
	error: Refused,
}) {}

/**
 * A new webhook or email address for an automation, by a person. The address holds its secret and is
 * answered only this once; the one before keeps working ten minutes. Sent again with the same key,
 * nothing new is made and no address is answered.
 */
export class AutomationHookMake extends Rpc.make("AutomationHookMake", {
	payload: {
		id: Id,
		key: Key,
		/** what sends to it; absent, a webhook */
		by: Schema.optionalKey(Schema.Literals(["webhook", "email"])),
	},
	success: Schema.Struct({
		/** a webhook's address, after the door's */
		path: Schema.NullOr(Schema.String),
		/** an email address's secret, for after the "+" of the workspace's */
		secret: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

/**
 * The caller's own automation secrets, by name: where each may be sent and what uses it, never a
 * value. One is added, and its value replaced, over POST /api/automations/secrets, so no value is
 * ever in a message of this contract.
 */
export class AutomationSecretList extends Rpc.make("AutomationSecretList", {
	success: Schema.Array(AutomationSecret),
	error: Refused,
}) {}

/** Takes a secret away, and its value with it on the agent service. An automation that is on and names it turns off. */
/** What a bot of the caller's has asked them for and they have not answered: the words, never a value. */
export class SecretAsks extends Rpc.make("SecretAsks", {
	payload: { bot: BotId },
	success: Schema.Array(SecretAskShown),
	error: Refused,
}) {}

/** The caller says no to a bot's ask for a secret. People only. */
export class SecretAskDecline extends Rpc.make("SecretAskDecline", {
	payload: { id: AskId },
	success: SecretAskShown,
	error: Refused,
}) {}

export class AutomationSecretRemove extends Rpc.make("AutomationSecretRemove", {
	payload: { name: SecretName },
	success: Schema.Struct({ name: SecretName }),
	error: Refused,
}) {}

/**
 * Whether automations are paused in Workspace settings: who paused them and when, and how many runs
 * going it stopped.
 */
export const PauseShown = Schema.Struct({
	paused: Schema.Boolean,
	by: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	at: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	stopped: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})

/** Whether automations are paused in Workspace settings. */
export class AutomationsPaused extends Rpc.make("AutomationsPaused", {
	success: PauseShown,
	error: Refused,
}) {}

/**
 * Pauses every automation, or lets them go again, by a person. While paused nothing is admitted,
 * runs going are stopped, and queued ones wait; no automation is turned on or off.
 */
export class AutomationsPause extends Rpc.make("AutomationsPause", {
	payload: { paused: Schema.Boolean, key: Key },
	success: Schema.Struct({ paused: Schema.Boolean }),
	error: Refused,
}) {}

/** The rules Kira comes with: each one a person set, for everywhere or one project. */
export class BuiltInRules extends Rpc.make("BuiltInRules", {
	success: RulesShown,
	error: Refused,
}) {}

/** Sets what a built-in rule does, everywhere or in one project; null takes back what was set there. */
export class BuiltInRuleSet extends Rpc.make("BuiltInRuleSet", {
	payload: {
		rule: BuiltInRule,
		project: Schema.NullOr(Id),
		does: Schema.NullOr(RuleDoes),
		key: Key,
	},
	success: RulesShown,
	error: Refused,
}) {}

/** Triage's rules, in the order a new issue is tried against them, and who is on triage. */
export class TriageRules extends Rpc.make("TriageRules", {
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Adds a rule after the others: an automation made and turned on by the person who asks. */
export class TriageRuleAdd extends Rpc.make("TriageRuleAdd", {
	payload: { rule: NewTriageRule, key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Puts Triage's rules in this order, each with whether the ones after it are tried too. */
export class TriageRulesArrange extends Rpc.make("TriageRulesArrange", {
	payload: { rules: Schema.Array(RulePlace), key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Takes a rule away: its automation is turned off and archived. */
export class TriageRuleRemove extends Rpc.make("TriageRuleRemove", {
	payload: { automation: Id, key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Says who takes turns at Triage, a week each, from this week on. */
export class TriageTurns extends Rpc.make("TriageTurns", {
	payload: { people: Schema.Array(Email), key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** The built-in rules for issues nobody touches: each one a person set, for everywhere or one project. */
export class StaleRules extends Rpc.make("StaleRules", {
	success: Schema.Array(StaleSet),
	error: Refused,
}) {}

/** How many issues one of those rules would change now, were it to do this there. */
export class StaleRuleCount extends Rpc.make("StaleRuleCount", {
	payload: { rule: StaleRule, project: Schema.NullOr(Id), does: StaleAfter },
	success: Schema.Int,
	error: Refused,
}) {}

/** Sets what one of those rules does, everywhere or in one project; null takes back what was set there. */
export class StaleRuleSet extends Rpc.make("StaleRuleSet", {
	payload: {
		rule: StaleRule,
		project: Schema.NullOr(Id),
		does: Schema.NullOr(StaleDoes),
		key: Key,
	},
	success: Schema.Array(StaleSet),
	error: Refused,
}) {}

/** How long an issue may take to reach a status: the workspace's rules, oldest first. */
export class Slas extends Rpc.make("Slas", {
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Makes one of those rules, or writes one over by its id. */
export class SlaKeep extends Rpc.make("SlaKeep", {
	payload: { sla: NewSla, key: Key },
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Takes one of those rules away. */
export class SlaDrop extends Rpc.make("SlaDrop", {
	payload: { id: Id, key: Key },
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Asks a member to take an automation over: they are told, and it is theirs once they turn it on. */
export class AutomationHandOver extends Rpc.make("AutomationHandOver", {
	payload: { id: Id, to: Schema.String, key: Key },
	success: Schema.Struct({}),
	error: Refused,
}) {}

/** Turns an automation off: nothing new runs. */
export class AutomationTurnOff extends Rpc.make("AutomationTurnOff", {
	payload: { id: Id, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** What a question answers of the lake now: a chart's rows, before it is saved. */
export class QuestionAsk extends Rpc.make("QuestionAsk", {
	payload: { question: Question },
	success: Schema.Array(Answer),
	error: Refused,
}) {}

/** The deploys of the team's Workers, newest first: of one Worker, or of all. */
export class DeployList extends Rpc.make("DeployList", {
	payload: { worker: Schema.optional(Schema.String) },
	success: Schema.Array(Deploy),
	error: Refused,
}) {}

/** The caller's open rows: assigned to them, their status to do or doing. */
export class RowsOpen extends Rpc.make("RowsOpen", {
	payload: {},
	success: Schema.Array(RowOpen),
	error: Refused,
}) {}

/**
 * The tables at the top of the workspace, or of one project, newest first. Archived ones only with
 * `archived`, which asks for them too, as a doc list's filter does; left out, the live ones alone.
 */
export class TableList extends Rpc.make("TableList", {
	payload: {
		project: Schema.optional(Id),
		archived: Schema.optional(Schema.Boolean),
		/** those in a doc too, each naming it as its home; a list that leaves it out has the top alone */
		inDocs: Schema.optional(Schema.Boolean),
	},
	success: Schema.Array(DataTable),
	error: Refused,
}) {}

/** One table, with its fields. */
export class TableGet extends Rpc.make("TableGet", {
	payload: { id: Id },
	success: DataTable,
	error: Refused,
}) {}

/** Makes a table, with no fields yet: at the top, where it may name a project, or in a doc. */
export class TableCreate extends Rpc.make("TableCreate", {
	payload: { table: NewTable, key: Key },
	success: DataTable,
	error: Refused,
}) {}

/** Renames a table, names its project, or archives or restores it. */
export class TableEdit extends Rpc.make("TableEdit", {
	payload: { id: Id, field: TableField_, was: Value, to: Value, key: Key },
	success: DataTable,
	error: Refused,
}) {}

/** Removes a table its maker opened and left as made; Changed when anything was done with it. */
export class TableDiscard extends Rpc.make("TableDiscard", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** Adds a field to a table: its id is new to the table, and its kind never changes. */
export class FieldAdd extends Rpc.make("FieldAdd", {
	payload: { table: Id, field: NewField, key: Key },
	success: DataTable,
	error: Refused,
}) {}

/** Renames a field, sets its choices, or retires or restores it. */
export class FieldEdit extends Rpc.make("FieldEdit", {
	payload: { table: Id, field: FieldId, change: FieldChange, key: Key },
	success: DataTable,
	error: Refused,
}) {}

/** Changes one part of how a table is shown: its views, or one's name, layout, columns, filters, sort or group. */
export class TableViewChange extends Rpc.make("TableViewChange", {
	payload: { table: Id, change: ViewChange, key: Key },
	success: DataTable,
	error: Refused,
}) {}

/** One page of a table's rows. */
export const RowPage = Schema.Struct({
	rows: Schema.Array(DataRow),
	next: Schema.NullOr(Schema.String),
	/** how many the table has, with its first page; null with the rest, and from a board of before */
	total: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** where the workspace's history stood when they were read; null from a board of before */
	mark: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})

/** What moved among a table's live rows since a page read them, by the page's mark. */
export class RowsMovedSince extends Rpc.make("RowsMovedSince", {
	payload: { table: Id, since: Schema.Int },
	success: RowsMoved,
	error: Refused,
}) {}

/** A table's rows a page at a time, in the order they were added. */
export class RowList extends Rpc.make("RowList", {
	payload: {
		table: Id,
		after: Schema.optional(Schema.String),
		take: Take,
		archived: Schema.optional(Schema.Boolean),
	},
	success: RowPage,
	error: Refused,
}) {}

/** Rows as their cards in a doc show them, by id: a row that is gone is left out. */
export class RowCards extends Rpc.make("RowCards", {
	payload: { ids: Schema.Array(Id).check(Schema.isMaxLength(ROW_CARDS_A_READ)) },
	success: Schema.Array(RowCard),
	error: Refused,
}) {}

/** One row, with its table and its history: what a row's own page shows beside its thread. */
export class RowGet extends Rpc.make("RowGet", {
	payload: { id: Id },
	success: Schema.Struct({ row: DataRow, table: DataTable, history: Schema.Array(Change) }),
	error: Refused,
}) {}

/** Adds a row to a table. */
export class RowAdd extends Rpc.make("RowAdd", {
	payload: { row: NewRow, key: Key },
	success: DataRow,
	error: Refused,
}) {}

/**
 * Writes some cells of a row, each as the caller saw it: refused as Changed only when one of
 * those cells has moved since.
 */
export class RowCells extends Rpc.make("RowCells", {
	payload: { id: Id, was: Cells, now: Cells, key: Key },
	success: DataRow,
	error: Refused,
}) {}

/** Assigns a row, or archives or restores it. */
export class RowEdit extends Rpc.make("RowEdit", {
	payload: { id: Id, field: RowField, was: Value, to: Value, key: Key },
	success: DataRow,
	error: Refused,
}) {}

/** The caller's inbox: their notices, newest first, and how many are unread. */
/** How the caller hears of things. */
export class NotificationsGet extends Rpc.make("NotificationsGet", {
	success: NotifySettings,
	error: Refused,
}) {}

/** Changes how the caller hears of things. A person's own. */
export class NotificationsSet extends Rpc.make("NotificationsSet", {
	payload: NotifyChange.fields,
	success: NotifySettings,
	error: Refused,
}) {}

export class InboxRead extends Rpc.make("InboxRead", {
	success: Inbox,
	error: Refused,
}) {}

/** Marks one of the caller's notices read, unread or done. Personal state: no history. */
export class NoticeMark extends Rpc.make("NoticeMark", {
	// `until`: when it wakes, if it is put to sleep now; null wakes it; none leaves it as it is
	payload: {
		id: Schema.Int,
		state: NoticeState,
		until: Schema.optional(Schema.NullOr(Schema.Int)),
	},
	success: Schema.Void,
	error: Refused,
}) {}

/** Marks what an automation told the caller read, unread or done. */
export class AutomationNoticeMark extends Rpc.make("AutomationNoticeMark", {
	payload: { id: Schema.Int, state: NoticeState },
	success: Schema.Void,
	error: Refused,
}) {}

/** Whether the caller follows an issue's or project's thread. */
export class Following extends Rpc.make("Following", {
	payload: { type: SubjectType, id: Id },
	success: Schema.Boolean,
	error: Refused,
}) {}

/**
 * The caller has seen a thread or a channel up to now: what is there is no
 * longer new to them. Personal state: no history, and it never moves back.
 */
export class ThreadSeen extends Rpc.make("ThreadSeen", {
	payload: { type: SubjectType, id: Id },
	success: Schema.Void,
	error: Refused,
}) {}

/** Follows a thread for the caller, or stops. Personal state: no history. */
export class FollowSet extends Rpc.make("FollowSet", {
	payload: { type: SubjectType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Refused,
}) {}

/** Joins two records; linking them the same way again turns that link back on. */
export class LinkSet extends Rpc.make("LinkSet", {
	payload: { link: NewLink, key: Key },
	success: Schema.String,
	error: Refused,
}) {}

/** Turns a link off. */
export class Unlink extends Rpc.make("Unlink", {
	payload: { link: NewLink, key: Key },
	success: Schema.String,
	error: Refused,
}) {}

/** A message as a thread shows it: with everything it carries. */
const MessageShown = Schema.Struct({
	...Message.fields,
	/** Its words were written by a bot its person doesn't trust. */
	outside: Schema.Boolean,
	/** The files it carries; their bytes are at /api/files/:id. */
	files: Schema.Array(File),
	/** The emoji on it, each with the members who put it there. */
	emoji: Schema.Array(Schema.Struct({ emoji: EmojiMark, members: Schema.Array(Schema.String) })),
	/** The Code sessions asked for in it, oldest first: what came of the asking. */
	sessions: Schema.Array(Id),
	/** It is pinned to its channel now. */
	pinned: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Who pinned it: the address of the person or the id of the bot; left out when it is not pinned. */
	pinnedBy: Schema.optional(Schema.String),
})

/** An issue's or project's thread, oldest first. */
export class Thread extends Rpc.make("Thread", {
	payload: { homeType: HomeType, home: Id },
	success: Schema.Array(MessageShown),
	error: Refused,
}) {}

/**
 * One page of a channel's messages, going out from where reading starts: older ones newest first,
 * newer ones oldest first. Replies are left out, and each message says what its thread holds. A
 * start at a message that is not in the channel reads from the newest. Whoever may read it.
 */
export class ChannelPage extends Rpc.make("ChannelPage", {
	payload: {
		id: Id,
		from: PageFrom,
		way: PageWay,
		/** where the page before this one ended; left out for the first */
		after: Schema.optional(Edge),
	},
	success: Schema.Struct({
		messages: Schema.Array(
			Schema.Struct({ ...MessageShown.fields, replies: Schema.NullOr(Replies) }),
		),
		/** where the next page this way begins, or null when there is none */
		next: Schema.NullOr(Edge),
	}),
	error: Refused,
}) {}

/**
 * The thread a message of a channel is in: its first message, then every reply, oldest first. Empty
 * when the channel has no such message. Whoever may read the channel.
 */
export class ChannelThread extends Rpc.make("ChannelThread", {
	payload: { id: Id, message: Id },
	success: Schema.Array(MessageShown),
	error: Refused,
}) {}

/**
 * Brings in a message from elsewhere, with its author (a member or a
 * contact) and its time. The id comes from the source, so a second run adds
 * nothing. Nobody is told. People only.
 */
export class MessageImport extends Rpc.make("MessageImport", {
	payload: { message: ImportedMessage, key: Key },
	success: Schema.Struct({ message: Message, added: Schema.Boolean }),
	error: Refused,
}) {}

/** Puts the caller's emoji on a message, or takes it off. A person's own. */
export class EmojiSet extends Rpc.make("EmojiSet", {
	payload: { message: Id, emoji: EmojiMark, on: Schema.Boolean },
	error: Refused,
}) {}

/**
 * One standing message, with who wrote it and where in words: what a
 * screen needs to start something from it. A retracted or purged message is
 * not found.
 */
export class MessageGet extends Rpc.make("MessageGet", {
	payload: { id: Id },
	success: Schema.Struct({ message: Message, asked: Schema.NullOr(Asked) }),
	error: Refused,
}) {}

export class MessagePost extends Rpc.make("MessagePost", {
	payload: { message: NewMessage, key: Key },
	success: Message,
	error: Refused,
}) {}

export class MessageEdit extends Rpc.make("MessageEdit", {
	payload: { id: Id, field: MessageField, was: Value, to: Value, key: Key },
	success: Message,
	error: Refused,
}) {}

/** What is attached to an issue or a project from other apps, oldest first. */
export class Attachments extends Rpc.make("Attachments", {
	payload: { homeType: AttachmentHome, home: Id },
	success: Schema.Array(Attachment),
	error: Refused,
}) {}

/** Attaches a web address to an issue or a project: once per address. */
export class AttachmentAttach extends Rpc.make("AttachmentAttach", {
	payload: { attachment: NewAttachment, key: Key },
	success: Attachment,
	error: Refused,
}) {}

/** Detaches an attachment, or puts it back. */
export class AttachmentEdit extends Rpc.make("AttachmentEdit", {
	payload: { id: Id, was: Schema.Boolean, to: Schema.Boolean, key: Key },
	success: Attachment,
	error: Refused,
}) {}

/** People outside the team, by name. */
export class Contacts extends Rpc.make("Contacts", {
	payload: { take: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })) },
	success: Schema.Array(Contact),
	error: Refused,
}) {}

/** Records someone from outside as an import met them: once, however often they are seen. People only. */
export class ContactMirror extends Rpc.make("ContactMirror", {
	payload: { contact: SeenContact, key: Key },
	success: Contact,
	error: Refused,
}) {}

/** Archives or restores a contact. */
export class ContactEdit extends Rpc.make("ContactEdit", {
	payload: { id: Id, was: Schema.Boolean, to: Schema.Boolean, key: Key },
	success: Contact,
	error: Refused,
}) {}

/** Erases an archived contact for good. People only. */
export class ContactPurge extends Rpc.make("ContactPurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

/** The files on an issue, a project or a message, oldest first. Their bytes are at /api/files/:id. */
export class Files extends Rpc.make("Files", {
	payload: { homeType: FileHome, home: Id },
	success: Schema.Array(File),
	error: Refused,
}) {}

/** Attaches bytes the caller uploaded within the hour to an issue, a project or a message. */
export class FileAttach extends Rpc.make("FileAttach", {
	payload: { id: Id, homeType: FileHome, home: Id, key: Key },
	success: File,
	error: Refused,
}) {}

/** Archives or restores a file: the one change a file takes. */
export class FileEdit extends Rpc.make("FileEdit", {
	payload: { id: Id, was: Schema.Boolean, to: Schema.Boolean, key: Key },
	success: File,
	error: Refused,
}) {}

// The calls are made in groups because their handlers are typed a group at a time (`served` in
// Handlers.ts): typed all at once, TypeScript gives up at about 256 calls, as it compares each
// handler with every call.

/** Who is here: people, bots, machines, what they may do, and what waits for a yes. */
/** Whoever made a call, as the gate admitted them: a member, or the bot acting for one. */
export class Caller extends Context.Service<Caller, Actor>()("kira/board/Caller") {}

/**
 * The gate every call passes but `Me`, `Join` and `BackupRestore` (Gate.ts): it admits the caller,
 * checks they may send this call, and gives it to the handler as `Caller`. Implemented once, in
 * `handlers`. The calls added after `.middleware(Gated)` below are the ones it does not cover.
 */
export class Gated extends RpcMiddleware.Service<Gated, { provides: Caller }>()(
	"kira/board/Gated",
	{
		error: Refused,
	},
) {}

export const PeopleCalls = RpcGroup.make(
	People,
	Bots,
	BotNames,
	BotDisconnect,
	HostedBots,
	HostedBotsShared,
	HostedBotMake,
	HostedBotCopy,
	HostedBotEdit,
	HostedBotRemove,
	HostedBotsRetired,
	HostedBotRestore,
	HostedBotDelete,
	HostedBotRetry,
	BotChats,
	BotChatsMine,
	BotChatGet,
	BotChatMade,
	BotChatCosts,
	BotSpend,
	BotChatHandoffs,
	BotChatStart,
	BotChatEdit,
	BotChatSeen,
	BotsMuted,
	BotMute,
	BotChatRetry,
	BotTasks,
	BotTaskAdd,
	BotTaskEdit,
	BotTaskRun,
	BotTaskRuns,
	BotNotes,
	BotNoteGet,
	BotNoteSave,
	BotNoteDrop,
	BotNoteHistory,
	BotNoteUndo,
	BotNoteProposals,
	BotNoteProposalAnswer,
	BotSuggestions,
	BotSuggestionAnswer,
	BotCheckIn,
	BotCheckInSet,
	SkillList,
	SkillGet,
	SkillMake,
	SkillEdit,
	SkillArchive,
	HostedBotSkills,
	BotTaskRemove,
	BotTemplates,
	BotWatches,
	BotWatchAdd,
	BotWatchPause,
	BotWatchRunsIn,
	BotWatchAddress,
	BotWatchRemove,
	Pulse,
	Connections,
	ConnectionGet,
	ConnectionStart,
	ConnectionConfirm,
	ConnectionToolName,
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
	PersonRemove,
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

/** Automations, their runs and secrets, and the rules that run by themselves. */
export const AutomationCalls = RpcGroup.make(
	AutomationList,
	AutomationGlances,
	AutomationGet,
	AutomationCreate,
	AutomationEdit,
	AutomationSaveDraft,
	AutomationTurnOn,
	AutomationTurnOff,
	AutomationHandOver,
	AutomationRunNow,
	AutomationsHere,
	IssueRepeat,
	AutomationHookMake,
	AutomationSecretList,
	SecretAsks,
	SecretAskDecline,
	AutomationSecretRemove,
	AutomationsPaused,
	AutomationsPause,
	BuiltInRules,
	BuiltInRuleSet,
	TriageRules,
	TriageRuleAdd,
	TriageRulesArrange,
	TriageRuleRemove,
	TriageTurns,
	StaleRules,
	StaleRuleCount,
	StaleRuleSet,
	Slas,
	SlaKeep,
	SlaDrop,
	AutomationRunRetry,
	AutomationRunGet,
	AutomationRunAgain,
	AutomationRunStop,
	AutomationRunTrace,
	AutomationRunList,
	AutomationRunsWaiting,
	AutomationRunsListed,
	QuestionAsk,
	AutomationNoticeMark,
).middleware(Gated)

/** Docs, designs, whiteboards, tables, dashboards and files. */
export const PageCalls = RpcGroup.make(
	DocList,
	DocGet,
	DocVersionGet,
	DocEdits,
	DocMentionedIn,
	DocCreate,
	FileDuplicate,
	DocEdit,
	DocSave,
	DocBodyEdit,
	DocSuggestions,
	DocSuggest,
	SuggestionWithdraw,
	HunkAccept,
	HunkReject,
	DesignEdit,
	DesignPaste,
	DesignVersions,
	DesignAgentEdits,
	DesignAgentEditsSeen,
	DesignRestore,
	WhiteboardGet,
	WhiteboardChanged,
	WhiteboardItems,
	WhiteboardItemAdd,
	WhiteboardItemRename,
	WhiteboardItemArchive,
	DocPurge,
	DocDiscard,
	TableDiscard,
	DashboardList,
	DashboardGet,
	DashboardCreate,
	DashboardEdit,
	TableList,
	RowsOpen,
	RowCards,
	TableGet,
	TableCreate,
	TableEdit,
	FieldAdd,
	FieldEdit,
	TableViewChange,
	RowList,
	RowsMovedSince,
	RowGet,
	RowAdd,
	RowCells,
	RowEdit,
	Attachments,
	AttachmentAttach,
	AttachmentEdit,
	Files,
	FileAttach,
	FileEdit,
).middleware(Gated)

/** Channels, messages, threads and the inbox. */
export const TalkCalls = RpcGroup.make(
	Channels,
	ProjectThreads,
	ChannelGet,
	ChannelCreate,
	PrivateChannelCreate,
	ChannelMemberAdd,
	ChannelLeave,
	DirectStart,
	ChannelEdit,
	ChannelPurge,
	ChannelMute,
	ProjectChannels,
	ThreadsMine,
	ThreadReplySeen,
	ChannelFiles,
	ChannelPins,
	PinSet,
	ChannelUnseen,
	InboxRead,
	NotificationsGet,
	NotificationsSet,
	NoticeMark,
	Following,
	FollowSet,
	ThreadSeen,
	Thread,
	ChannelPage,
	ChannelThread,
	MessageImport,
	EmojiSet,
	MessageGet,
	MessagePost,
	MessageEdit,
).middleware(Gated)

/** Issues, projects, code, and everything else. */
export const WorkCalls = RpcGroup.make(
	IssueList,
	IssuePlace,
	IssueCounts,
	IssueGet,
	IssueDelegation,
	IssueFile,
	IssueCopy,
	IssueReorder,
	IssueImport,
	IssueEdit,
	ProjectList,
	ProjectGet,
	ProjectCreate,
	ProjectEdit,
	ProjectPurge,
	IssuePurge,
	Labels,
	LabelCreate,
	LabelEdit,
	Milestones,
	MilestoneCreate,
	MilestoneEdit,
	CodeNotes,
	CodePullComments,
	CodeReviewAsk,
	CodeCommentAdd,
	CodeCommentEdit,
	CodeViewed,
	CodeList,
	CodeGet,
	CodeReviews,
	CodeStart,
	CodeHost,
	CodeRetry,
	CodeTerminal,
	CodeEdit,
	Search,
	LinkSet,
	Unlink,
	Stars,
	StarSet,
	Views,
	IssueTemplates,
	IssueTemplateSave,
	IssueTemplateArchive,
	ViewSave,
	ViewRename,
	ViewDelete,
	ViewShare,
	ViewEdit,
	ErrorList,
	ErrorGet,
	ErrorEdit,
	ErrorLink,
	DeployList,
	Contacts,
	ContactMirror,
	ContactEdit,
	ContactPurge,
	Undo,
	GoBack,
	GoBackPlan,
	GroupUndo,
	GroupUndoPlan,
	GroupChanges,
	ImportList,
	ImportConfirm,
	ImportStop,
	UndoLast,
	WorkspaceSizeGet,
	BackupTake,
)
	.middleware(Gated)
	.add(BackupRestore)

/**
 * Every call a page or a bot may make. An answer only ever gains fields, and a field it gains
 * decodes to a default when missing (withDecodingDefaultKey): for a while after a deploy, a page
 * already on the new version still meets a Durable Object running the one before, and a field
 * it requires would leave that page empty.
 */
export const Api = PeopleCalls.merge(AutomationCalls, PageCalls, TalkCalls, WorkCalls)
