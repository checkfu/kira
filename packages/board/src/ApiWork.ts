import { Asked } from "./Approvals.ts"
import { Backup } from "./Backup.ts"
import { DelegationState } from "./BotDelegations.ts"
import { CarryShown } from "./CarryWords.ts"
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
	CodeSessionListed,
	CodeTerminal as CodeTerminalReach,
	NewCodeSession,
	NewHostedSession,
} from "./CodeSessions.ts"
import { SessionTerminal } from "./CodeTerminals.ts"
import { Contact, SeenContact } from "./Contacts.ts"
import { Cost } from "./Costs.ts"
import { RowFound } from "./DataTables.ts"
import { Deploy } from "./Deploys.ts"
import { DocListed } from "./Docs.ts"
import {
	ErrorField,
	ErrorGroup,
	ErrorListed,
	ErrorSample,
	ErrorState,
	ReleaseCount,
} from "./Errors.ts"
import { GoBackLine } from "./GoBack.ts"
import { HookHeard } from "./HookEvents.ts"
import { Import, PeopleMatches } from "./Imports.ts"
import { PlaceInList } from "./IssuePlace.ts"
import { IssueTemplate, NewIssueTemplate } from "./IssueTemplates.ts"
import {
	ImportedIssue,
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
import { SessionShown, SessionWork } from "./MachineWords.ts"
import { MessageFound } from "./Messages.ts"
import { Milestone, MilestoneField, MilestoneListed, NewMilestone } from "./Milestones.ts"
import { NewProject, Project, ProjectField, ProjectFilter, ProjectListed } from "./Projects.ts"
import { PullCommentsRead } from "./PullComments.ts"
import { PullRequest, Review } from "./PullRequests.ts"
import { Refused } from "./Refused.ts"
import { Repeating } from "./Repeats.ts"
import { SessionLine, UndoGroup, UndoRun } from "./Sessions.ts"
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

/** The deploys of the team's Workers, newest first: of one Worker, or of all. */
export class DeployList extends Rpc.make("DeployList", {
	payload: { worker: Schema.optional(Schema.String) },
	success: Schema.Array(Deploy),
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
