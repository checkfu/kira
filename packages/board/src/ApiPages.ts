import { PastedFrom } from "./CopiedWords.ts"
import { ChangeListed } from "./Activity.ts"
import { Attachment, AttachmentHome, NewAttachment } from "./Attachments.ts"
import { ChartAnswered, Dashboard, DashboardField, NewDashboard } from "./Dashboards.ts"
import {
	Cells,
	DataRow,
	DataTable,
	FieldChange,
	FieldId,
	NewField,
	NewRow,
	GridPaste,
	NewTable,
	ROW_CARDS_A_READ,
	RowCard,
	RowField,
	RowOpen,
	RowsMoved,
	TableField_,
} from "./DataTables.ts"
import {
	AgentEdit,
	CANVAS_OPS,
	ComparisonTarget,
	SavedPair,
	CanvasEdited,
	CanvasHome,
	CanvasOp,
	CanvasPasted,
	CanvasVersion,
	HTML_LIMIT,
	VersionLabel,
} from "./Designs.ts"
import {
	BodyDigest,
	BodyEdited,
	BodyOp,
	Doc,
	DocField,
	DocFilter,
	DocListed,
	DocPlace,
	DocVersion,
	NewDoc,
	TextEdit,
} from "./Docs.ts"
import { File, FileHome } from "./Files.ts"
import { IssueRef } from "./Issues.ts"
import { MessageFound } from "./Messages.ts"
import { Refused } from "./Refused.ts"
import { Value } from "./Sql.ts"
import { HUNKS_LIMIT, ProposedEdit, Suggestion } from "./Suggestions.ts"
import { ViewEdit } from "./TableViews.ts"
import { Change, ChangeOffered, Id } from "./Values.ts"
import { ItemName, NewWhiteboardItem, WhiteboardItem } from "./WhiteboardItems.ts"
import { WhiteboardChange, WhiteboardRead } from "./Whiteboards.ts"
import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Gated, Key, Take } from "./ApiShared.ts"

/** Docs, oldest first: the whole tree, or one project's or one issue's. */
export class DocList extends Rpc.make("DocList", {
	payload: { filter: DocFilter },
	success: Schema.Array(DocListed),
	error: Refused,
}) {}

/** What a doc sits under: an issue, by its number, with its project, a row of a table, or another doc. */
const DocUnder = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("issue"),
		number: Schema.Int,
		title: Schema.String,
		/** the issue's project: a doc under an issue names none of its own */
		project: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	Schema.Struct({ type: Schema.Literal("doc"), id: Id, title: Schema.String }),
	Schema.Struct({ type: Schema.Literal("row"), id: Id, title: Schema.String }),
])

/** A doc with its text, its history, and the versions of its text that are kept. */
export class DocGet extends Rpc.make("DocGet", {
	payload: { id: Id },
	success: Schema.Struct({
		doc: Doc,
		/** its newest lines, oldest first */
		history: Schema.Array(ChangeListed),
		/** who it was made by, and through which bot: its first line may be long past the newest */
		made: Schema.NullOr(ChangeListed).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** The fields whose current words an untrusted bot wrote: "body" for the text. */
		outside: Schema.Array(Schema.String),
		versions: Schema.Array(DocVersion),
		/** What it sits under, named so a page can link to it: null at the top, or when that is gone. */
		under: Schema.optionalKey(Schema.NullOr(DocUnder)),
		/** The row of a table it is on, itself or with the docs above it. */
		row: Schema.optionalKey(Schema.NullOr(Id)),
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

/** Moves a doc to another place, its home and its project in one. Changed when it is not where `from` says. */
export class DocMove extends Rpc.make("DocMove", {
	payload: { id: Id, from: DocPlace, to: DocPlace, key: Key },
	success: Doc,
	error: Refused,
}) {}

/** Renames a doc, sets its project, or archives it. A page from before DocMove also moves it (home). */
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

/** What a caller that held a doc's body at `since` lacks (0: it holds nothing). */
export class DocBodyGet extends Rpc.make("DocBodyGet", {
	payload: { id: Id, since: Schema.Int },
	success: BodyEdited,
	error: Refused,
}) {}

/**
 * Changes a doc's body by ops, from a caller that held it at `since`, and answers what that
 * caller lacks, as DocBodyGet does. At most 200 ops a call. `opened` is the edit count
 * the caller's page first read the doc at: typing there begins a line of its own.
 */
export class DocBodyEdit extends Rpc.make("DocBodyEdit", {
	payload: {
		id: Id,
		since: Schema.Int,
		opened: Schema.optional(Schema.Int),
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

/** The pages and layers of a design file's canvas that the caller lacks, counting from the edit count it held (0: nothing). */
export class DesignGet extends Rpc.make("DesignGet", {
	payload: { id: Id, since: Schema.Int },
	success: CanvasEdited,
	error: Refused,
}) {}

/** Changes a design file's canvas by ops, and answers what the caller lacks, as DesignGet does. */
export class DesignEdit extends Rpc.make("DesignEdit", {
	payload: {
		id: Id,
		since: Schema.Int,
		ops: Schema.Array(CanvasOp).check(Schema.isMaxLength(CANVAS_OPS)),
		/** a paste too large for one call: where it was copied from */
		pasted: Schema.optional(PastedFrom),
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

export class DesignCompare extends Rpc.make("DesignCompare", {
	payload: { id: Id, target: ComparisonTarget },
	success: SavedPair,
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
 * Gives a version of a canvas a label, the one shown with no mark: it is then kept however many
 * come after. Empty words take the label off. Answers the version's mark.
 */
export class DesignNameVersion extends Rpc.make("DesignNameVersion", {
	payload: { id: Id, label: VersionLabel, mark: Schema.optional(Schema.Int) },
	success: Schema.Struct({ mark: Schema.Int }),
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
class WhiteboardChanged extends Rpc.make("WhiteboardChange", {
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

/** The workspace's dashboards, newest first; archived ones when asked for. */
export class DashboardList extends Rpc.make("DashboardList", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(Dashboard),
	error: Refused,
}) {}

/** One dashboard, each chart with what its question answers now, and its history. */
export class DashboardGet extends Rpc.make("DashboardGet", {
	/** offset: the page's minutes from UTC, so a chart's days and weeks are the reader's own */
	payload: { id: Id, offset: Schema.optional(Schema.Int), zone: Schema.optional(Schema.String) },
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
	payload: { table: Id, change: ViewEdit, key: Key },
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
	success: Schema.Struct({
		row: DataRow,
		table: DataTable,
		history: Schema.Array(ChangeOffered),
	}),
	error: Refused,
}) {}

/** Appends one paste as a single undoable change group. */
export class RowsPaste extends Rpc.make("RowsPaste", {
	payload: { paste: GridPaste },
	success: Schema.Array(Id),
	error: Refused,
}) {}
/** Undo one grid paste or its previous undo and answer only the rows put back. */
export class RowsPasteUndo extends Rpc.make("RowsPasteUndo", {
	payload: { table: Id, from: Id, key: Key },
	success: Schema.Array(Id),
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

/** Docs, designs, whiteboards, tables, dashboards and files. */
export const PageCalls = RpcGroup.make(
	DocList,
	DocGet,
	DocVersionGet,
	DocEdits,
	DocMentionedIn,
	DocCreate,
	FileDuplicate,
	DocMove,
	DocEdit,
	DocSave,
	DocBodyGet,
	DocBodyEdit,
	DocSuggestions,
	DocSuggest,
	SuggestionWithdraw,
	HunkAccept,
	HunkReject,
	DesignGet,
	DesignEdit,
	DesignPaste,
	DesignCompare,
	DesignVersions,
	DesignAgentEdits,
	DesignAgentEditsSeen,
	DesignRestore,
	DesignNameVersion,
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
	RowsPaste,
	RowsPasteUndo,
	RowCells,
	RowEdit,
	Attachments,
	AttachmentAttach,
	AttachmentEdit,
	Files,
	FileAttach,
	FileEdit,
).middleware(Gated)
