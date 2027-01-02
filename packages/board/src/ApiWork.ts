import { ChangeListed } from "./Activity.ts"
import { Asked } from "./Approvals.ts"
import { DelegationState } from "./BotDelegations.ts"
import {
	CodeComment,
	CodeCommentField,
	NewCodeComment,
	CodeNotes as NotesOnCode,
	ViewedMark,
} from "./CodeComments.ts"
import {
	CodeSession,
	CodeSessionField,
	CodeSessionFilter,
	PromptWords,
	PromptMatches,
	CodeSessionListed,
	NewCodeSession,
	NewHostedSession,
	SessionLeft,
} from "./CodeSessions.ts"
import { Contact, SeenContact } from "./Contacts.ts"
import { Cost } from "./Costs.ts"
import { RowFound } from "./DataTables.ts"
import { DocListed } from "./Docs.ts"
import { GoBackLine, Preview, Reviewed } from "./GoBack.ts"
import { HookHeard } from "./HookEvents.ts"
import { Import, PeopleMatches } from "./Imports.ts"
import { PlaceInList } from "./IssuePlace.ts"
import { IssueTemplate, NewIssueTemplate } from "./IssueTemplates.ts"
import {
	Issue,
	IssueField,
	IssueFilter,
	IssueGroup,
	IssueListed,
	IssueOrder,
	IssueRef,
	IssueToFile,
	Status,
	SubIssue,
} from "./Issues.ts"
import { Label, LabelField, NewLabel } from "./Labels.ts"
import { LinkShown, NewLink } from "./Links.ts"
import { AgentOptions, SessionShown, SessionWork } from "./MachineWords.ts"
import { ContextUse } from "./CodeFeed.ts"
import { MessageFound } from "./Messages.ts"
import { PrefixShown } from "./Prefixes.ts"
import { Cycle, CycleField, CycleLater, CycleListed, CycleMove, NewCycle } from "./Cycles.ts"
import { Milestone, MilestoneField, MilestoneListed, NewMilestone } from "./Milestones.ts"
import {
	NewProject,
	Project,
	ProjectField,
	ProjectFilter,
	ProjectListed,
	ProjectWas,
} from "./Projects.ts"
import { PullCommentsRead, PullOpened } from "./PullComments.ts"
import { PullListed, PullRequest, PullToStart, SessionPull } from "./PullRequests.ts"
import { SaidFound, SavedWord } from "./Said.ts"
import { Refused } from "./Refused.ts"
import { Repeating } from "./Repeats.ts"
import { GroupAction, GroupPreview, SessionLine, UndoGroup, UndoRun } from "./Sessions.ts"
import { Value } from "./Sql.ts"
import { StarType, StarredList } from "./Stars.ts"
import { Change, Id, Title } from "./Values.ts"
import { NewView, View, ViewField } from "./Views.ts"
import { WorkspaceSize } from "./WorkspaceSize.ts"
import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Gated, Key, Take, page } from "./ApiShared.ts"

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

/** The line the rest of a history is before, for `ActivityPage`; null when there is no more of it. */
const EARLIER = Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/**
 * One page of what happened to an issue or a project, oldest line first: those before a line, or
 * with none given the newest two pages, the first of which the record's own read held already. Read
 * from the newest, so a page kept open misses none of the lines made since. `named` is the issues its lines name as what one duplicated or was under.
 */
export class ActivityPage extends Rpc.make("ActivityPage", {
	payload: {
		type: Schema.Literals(["issue", "project"]),
		id: Id,
		before: Schema.optional(Schema.Int),
	},
	success: Schema.Struct({
		history: Schema.Array(ChangeListed),
		earlier: EARLIER,
		named: Schema.Array(IssueRef),
	}),
	error: Refused,
}) {}

export class IssueGet extends Rpc.make("IssueGet", {
	payload: { number: Schema.Int },
	success: Schema.Struct({
		issue: Issue,
		/** its newest lines, oldest first; `ActivityPage` answers those before them */
		history: Schema.Array(ChangeListed),
		earlier: EARLIER,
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
		/** the issues its history names as what it duplicated or was under, now or before */
		named: Schema.Array(IssueRef).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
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

/** Changes one field. `was` is what the screen showed: refused as Changed if it has moved on. */
export class IssueEdit extends Rpc.make("IssueEdit", {
	payload: { id: Id, field: IssueField, was: Value, to: Value, key: Key },
	success: Issue,
	error: Refused,
}) {}

/** How many issues one change to many at once may name. */
export const EDITS_AT_ONCE = 500

/**
 * The same kind of change to many issues at once (KIR-1407): each one stands alone, as IssueEdit
 * would make it, and answers why it was not made, null when it was. One call, so what pages read
 * is read again once.
 */
export class IssueEditMany extends Rpc.make("IssueEditMany", {
	payload: {
		edits: Schema.Array(Schema.Struct({ id: Id, field: IssueField, was: Value, to: Value })).check(
			Schema.isMinLength(1),
			Schema.isMaxLength(EDITS_AT_ONCE),
		),
		key: Key,
	},
	success: Schema.Array(Schema.Struct({ id: Id, reason: Schema.NullOr(Schema.String) })),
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
		/** its newest lines, as an issue's */
		history: Schema.Array(ChangeListed),
		earlier: EARLIER,
		/** The fields whose current words an untrusted bot wrote. */
		outside: Schema.Array(Schema.String),
		links: Schema.Array(LinkShown),
		/** what its machines said they could not remove of its deleted sessions; none from an older server */
		left: Schema.Array(SessionLeft).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** what its repository's webhook is known to send; none without a repository, or from an older server */
		hook: Schema.optionalKey(HookHeard),
		/** the same of each of its other repositories; none from an older server */
		moreHooks: Schema.optionalKey(
			Schema.Array(Schema.Struct({ repo: Schema.String, hook: HookHeard })),
		),
		/** who alone sets where its sessions run and what they are given: its lead, or its maker; none from an older server */
		answers: Schema.optionalKey(Schema.NullOr(Schema.String)),
	}),
	error: Refused,
}) {}

export class ProjectCreate extends Rpc.make("ProjectCreate", {
	payload: { project: NewProject, key: Key },
	success: Project,
	error: Refused,
}) {}

export class ProjectEdit extends Rpc.make("ProjectEdit", {
	payload: { id: Id, field: ProjectField, was: ProjectWas, to: Value, key: Key },
	success: Project,
	error: Refused,
}) {}

/** Says yes to a connection's use by a project's hosted sessions, as its person saw it, or takes it back. */
export class ProjectAllowTools extends Rpc.make("ProjectAllowTools", {
	payload: {
		id: Id,
		connection: Id,
		/** what is said yes to (`digestOfUse`); null takes the yes back */
		digest: Schema.NullOr(Schema.String.check(Schema.isMaxLength(100))),
		key: Key,
	},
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

/** A session is gone for good: archived first, its person's to purge. The code host is untouched. */
export class CodePurge extends Rpc.make("CodePurge", {
	payload: { id: Id, key: Key },
	error: Refused,
}) {}

export class CodePromptSearch extends Rpc.make("CodePromptSearch", {
	payload: { text: PromptWords },
	success: PromptMatches,
	error: Refused,
}) {}

/** Coding sessions, newest first: the caller's own, or everyone's with `filter.everyone`. */
export class CodeList extends Rpc.make("CodeList", {
	payload: { filter: CodeSessionFilter, after: Schema.optional(Schema.String), take: Take },
	success: page(CodeSessionListed),
	error: Refused,
}) {}

/** Another session, as a link to it says it. */
const OtherSession = Schema.Struct({ id: Id, title: Schema.String })

/** A session, with its history. Everyone in the workspace may read one; only its owner changes it. */
export class CodeGet extends Rpc.make("CodeGet", {
	payload: { id: Id, turn: Schema.optionalKey(Schema.String) },
	success: Schema.Struct({
		session: CodeSession,
		savedTurn: Schema.optionalKey(Schema.Array(SavedWord)),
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
		/** how much of its model's context the session fills; null until that is known */
		context: Schema.NullOr(ContextUse).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** What its agent on a machine lets its person choose; null until its machine has said, and on the host. */
		agentOptions: Schema.NullOr(AgentOptions).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** Its person gave its agent a browser on its machine, which they may watch there and take over. */
		browser: Schema.optionalKey(Schema.Literal(true)),
		/** The session it goes on from, and the last that went on from it (`here`: in its folder); null for none. */
		wentOnFrom: Schema.NullOr(OtherSession).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		wentOnIn: Schema.NullOr(Schema.Struct({ ...OtherSession.fields, here: Schema.Boolean })).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** Not started because its person already has all their runs going: it waits for one to end. */
		waitsForSlot: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** Its fields stamped outside: "created" when what it was started with held words from outside. */
		outside: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	error: Refused,
}) {}

/**
 * The open pull requests from sessions' own branches, newest first: their number, where the
 * code host shows them, and how their checks stand. Everyone in the workspace may read them.
 * `seen` is how many pull requests the code host has told of here, open or not: none until
 * its hook is set up.
 */
export class SessionPulls extends Rpc.make("SessionPulls", {
	success: Schema.Struct({
		pulls: Schema.Array(SessionPull),
		seen: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
	error: Refused,
}) {}

/**
 * The open pull requests on every project's repository, the last changed first, with their checks,
 * the session each is from and the issues it fixes. Everyone in the workspace may read them. `seen`
 * is how many the code host has told of, as SessionPulls says it.
 */
export class PullsOpen extends Rpc.make("PullsOpen", {
	// A page opened before pagination sends no payload.
	payload: Schema.NullishOr(Schema.Struct({ after: Schema.String })),
	success: Schema.Struct({
		open: Schema.Array(PullListed),
		/** more are open than these */
		more: Schema.Boolean,
		cursor: Schema.optionalKey(Schema.String),
		seen: Schema.Int,
	}),
	error: Refused,
}) {}

/**
 * One pull request on a project's repository, open or not, by its id ("owner/name#7"), and what was
 * written on it. Its description and its files are the code host's, which the server asks (PullApi).
 */
export class PullGet extends Rpc.make("PullGet", {
	payload: { id: Schema.String.check(Schema.isMaxLength(300)) },
	success: PullOpened,
	error: Refused,
}) {}

/** The open pull requests on a project's repository that a session can start from, newest first. */
export class PullsToStart extends Rpc.make("PullsToStart", {
	payload: { project: Id },
	success: Schema.Array(PullToStart),
	error: Refused,
}) {}

/** A session's changes as people left them: the comments on its lines, and the files the reader looked at. */
export class CodeNotes extends Rpc.make("CodeNotes", {
	payload: { session: Id },
	success: NotesOnCode,
	error: Refused,
}) {}

/** What people and bots wrote on a session's pull requests at the code host, oldest first. Every word is from outside. */
export class CodePullComments extends Rpc.make("CodePullComments", {
	payload: { session: Id },
	success: PullCommentsRead,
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
 * Has a session on the caller's own machine, stopped at its plan's limit, go on by itself once the plan
 * can be used again: at `resets`, as its page showed it. Null calls that off. Only its owner.
 */
export class CodeResume extends Rpc.make("CodeResume", {
	payload: { id: Id, resets: Schema.NullOr(Schema.Int) },
	success: CodeSession,
	error: Refused,
}) {}

/**
 * Starts a session on one of the caller's own machines, by one of its
 * agents. A person's to do, never a bot's.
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
	payload: { action: GroupAction, key: Key },
	success: UndoRun,
	error: Refused,
}) {}

/** Newest imports first. Only open imports include offers, matches and selections. People only. */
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
	success: GroupPreview,
	error: Refused,
}) {}

const RecordType = Schema.Literals(["issue", "project"])

/** Sets an issue or a project back to how it was just after one of its changes. People only. */
export class GoBack extends Rpc.make("GoBack", {
	payload: { type: RecordType, id: Id, reviewed: Reviewed, key: Key },
	success: Schema.Array(GoBackLine),
	error: Refused,
}) {}

/** What going back would do, field by field, without doing it. People only. */
export class GoBackPlan extends Rpc.make("GoBackPlan", {
	payload: { type: RecordType, id: Id, seq: Schema.Int },
	success: Preview,
	error: Refused,
}) {}

/** What an undo touched. `left`: the blocks of a doc it left as they are, changed by someone since. */
export const Undone = Schema.Struct({
	type: Schema.String,
	record: Schema.String,
	left: Schema.optional(Schema.Int),
	/**
	 * The line of history the undo wrote, the first when it wrote several: undoing that line is a
	 * redo, of all of them. A board from before leaves it out for several.
	 */
	line: Schema.optional(Schema.Int),
	/** what the undo key put back, in words ("your priority change on KIR-28"); a board from before leaves it out */
	what: Schema.optional(Schema.String),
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

/** An automation a search found by its name. */
const AutomationFound = Schema.Struct({
	id: Id,
	title: Schema.String,
	archived: Schema.Boolean,
})

type AutomationFound = typeof AutomationFound.Type

/** A doc a search found, with the line of its text that holds the words, when one does. */
const DocFound = Schema.Struct({
	...DocListed.fields,
	line: Schema.optional(Schema.String),
})

type DocFound = typeof DocFound.Type

/**
 * What one search over issues, projects, docs, messages, table rows, automations and conversations
 * found: at most `take` of each kind. An issue's number ("KIR-12") puts that issue first. Rows,
 * automations and conversations are empty from a board before they were searched.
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
	/** coding sessions and chats with bots, by what was said in them */
	said: Schema.Array(SaidFound).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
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

/** Renames or recolors a label, or archives or restores it. Its color is a person's alone. */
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

/** The workspace's cycles, the earliest first, each with how far along it is. */
export class Cycles extends Rpc.make("Cycles", {
	success: Schema.Array(CycleListed),
	error: Refused,
}) {}

/**
 * The issues put in a cycle after its first day, the newest first, read from the history. `offset`
 * is the reader's minutes from UTC: the day ends when theirs does.
 */
export class CycleAdded extends Rpc.make("CycleAdded", {
	payload: { id: Id, offset: Schema.Int },
	success: Schema.Array(CycleLater),
	error: Refused,
}) {}

/** Makes a cycle. Refused where it would share a day with another. */
export class CycleCreate extends Rpc.make("CycleCreate", {
	payload: { cycle: NewCycle, key: Key },
	success: Cycle,
	error: Refused,
}) {}

/** Renames a cycle, moves its days, opens it again, or deletes it (archives) or brings it back. */
export class CycleEdit extends Rpc.make("CycleEdit", {
	payload: { id: Id, field: CycleField, was: Value, to: Value, key: Key },
	success: Cycle,
	error: Refused,
}) {}

/** Closes a cycle, its unfinished issues going where the person says. */
export class CycleClose extends Rpc.make("CycleClose", {
	payload: { id: Id, move: CycleMove, key: Key },
	success: Cycle,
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

/** The issue prefix, what the next issue will be called, and the prefixes it had before. */
export class WorkspacePrefix extends Rpc.make("WorkspacePrefix", {
	success: PrefixShown,
	error: Refused,
}) {}

/**
 * Changes the issue prefix: one to five capitals. Every issue takes the new key and the old one
 * still reaches it. `was` is the prefix the caller saw; one that has moved since is refused.
 * A member's to change, written to history and undone like any change.
 */
export class WorkspacePrefixSet extends Rpc.make("WorkspacePrefixSet", {
	payload: { to: Schema.String, was: Schema.optional(Schema.String), key: Key },
	success: PrefixShown,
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

/** Issues, projects, code, and everything else. */
export const WorkCalls = RpcGroup.make(
	IssueList,
	IssuePlace,
	IssueCounts,
	IssueGet,
	ActivityPage,
	IssueDelegation,
	IssueFile,
	IssueCopy,
	IssueReorder,
	IssueEdit,
	IssueEditMany,
	ProjectList,
	ProjectGet,
	ProjectCreate,
	ProjectEdit,
	ProjectPurge,
	ProjectAllowTools,
	IssuePurge,
	Labels,
	LabelCreate,
	LabelEdit,
	Milestones,
	MilestoneCreate,
	MilestoneEdit,
	Cycles,
	CycleAdded,
	CycleCreate,
	CycleEdit,
	CycleClose,
	CodeNotes,
	CodePullComments,
	CodeCommentAdd,
	CodeCommentEdit,
	CodeViewed,
	CodePromptSearch,
	CodeList,
	CodePurge,
	CodeGet,
	SessionPulls,
	PullsOpen,
	PullGet,
	PullsToStart,
	CodeStart,
	CodeHost,
	CodeRetry,
	CodeResume,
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
	Contacts,
	ContactMirror,
	ContactEdit,
	ContactPurge,
	WorkspacePrefix,
	WorkspacePrefixSet,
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
).middleware(Gated)
