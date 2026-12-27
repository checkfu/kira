import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { FILTER_KEY, filterKey } from "./issue/Keys.ts"
import { GridAttempt, GridReply } from "./kira/Tables.ts"
import { keptDrawn } from "./Drawn.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import type { Looks } from "./Looking.ts"
import { ArchivedBanner, archivedWords, lockedWords } from "./ArchivedBanner.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { leavePrompt, saveAfterPause } from "./SaveAfterPause.ts"
import { whenHidden } from "./WhenHidden.ts"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { withColors } from "@kira/board/DataTables"
import { LabelColor } from "@kira/board/Labels"
import { choiceColorList, choiceOptions } from "./table/Choices.ts"
import { linkSaid, passesFilters, rowOrder } from "@kira/board/RowsAsked"
import type { DataRow, DataTable, TableField } from "@kira/board/DataTables"
import { FilterOp, ViewFilter } from "@kira/board/TableFilters"
import { ViewChange } from "@kira/board/TableViews"
import {
	AddField,
	AddRow,
	AddRows,
	ArchivedRowsOf,
	ArchiveRows,
	ArchiveTable,
	ChangeTableView,
	DiscardTable,
	Docs,
	DownloadTable,
	EditField,
	Everything,
	failureText,
	GetMe,
	Issues,
	meOf,
	People,
	peopleOf,
	prefixShown,
	Projects,
	emptyWords,
	readFailed,
	refusedAs,
	RenameTable,
	RowsOf,
	SetCells,
	RereadRows,
	StartRowsImport,
	UndoRowsImport,
	TableOf,
	UNTITLED_TABLE,
} from "./Kira.ts"
import {
	archivedShown,
	archivingTo,
	ArchivingField,
	ArchivingManyField,
	AS_READ,
	leaving,
	READ_BACK,
} from "./Archiving.ts"
import { isMember } from "./Members.ts"
import { docsNamed, issuesNamed } from "./Naming.ts"
import { linkOptions } from "./TableLinks.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { Presence } from "./PulseLine.ts"
import { NameFirst, record, recordActions } from "./RecordPage.ts"
import { visitNoted } from "./doc/Visits.ts"
import { recordMore } from "./RecordMore.ts"
import { rowIn } from "./AutomateLink.ts"
import { AppRoute, docsHref, rowHref, tableHref } from "./routes.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { RecordBoard } from "./ui/uicontext/components/RecordBoard.ts"
import type { BoardCard, BoardColumn } from "./ui/uicontext/components/RecordBoard.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { toolbarTrigger } from "./ListToolbar.ts"
import { menuTriggerStyle } from "./ui/uicontext/components/Menu.ts"
import { focusOpened, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { Button, buttonStyle } from "./ui/uicontext/components/Button.ts"
import { CopyLink } from "./CopyLink.ts"
import { DataGrid } from "./ui/uicontext/components/DataGrid.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { leftOutNote, pastedNote, pastedRows, unreadPreview } from "./PastedRows.ts"
import { Input, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { View, visibleFields } from "./ui/uicontext/components/domain/Record.ts"
import { TITLE } from "./ui/uicontext/components/domain/RecordQuery.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	closeToast,
	onToastAction,
	showToast,
	ToastProvider,
} from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	askedBy,
	cleared,
	edited,
	filterButton,
	filteredBy,
	Filtering,
	filterPills,
	FilterValue,
	filteringOf,
	notFiltering,
	picked,
	removed,
	TableFilterMenu,
} from "./table/Filters.ts"
import type { Filtered, FilterStep } from "./table/Filters.ts"
import { readingOf, readingWords, readsOn, rowsRead } from "./table/Reading.ts"
import { viewRoute } from "./table/ViewAddress.ts"
import { ViewTabs } from "./table/ViewTabs.ts"
import {
	LostCell,
	cellOf,
	DROPPED_TYPING,
	itemOf,
	overtaken,
	propertyOf,
	ROWS_TOO_LONG,
	rowCellsOf,
	settled,
	shown,
	titleFieldOf,
	writeOf,
} from "./table/Cells.ts"
import { lostCellToast, sendCell } from "./table/CellWrite.ts"
import {
	AddedKind,
	AddingField,
	COLUMN_ACTIONS,
	columnForm,
	FORM_DROPPED,
	formChanged,
	formDroppedToast,
	formUndoEvent,
	newFieldOf,
	OpenForm,
	readForm,
	RenamingField,
} from "./table/ColumnForm.ts"
import { arranged, columnChanges, propertiesMenu, shownView } from "./table/Columns.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// A table's page, /table/:id: its rows as a grid, a column per live field, the first text field
// the frozen title column. A cell is written in place, as one write of that cell as the writer saw
// it, so two people writing different cells of a row never refuse each other. Fields are added,
// renamed and retired from the column headers; retired ones wait under the grid to be restored.

/**
 * The table's name with words typed in it that the board does not hold.
 *
 * `Typing`: typed over `saw`, the name the page showed as the typing began. That, and not the
 * name the page holds as the field is left, is what the rename says the name was: the page reads
 * again while a person types, so by then it may hold someone else's newer name, and a rename
 * checked against that one would replace it without a word to anyone.
 *
 * `Sent`: the field was left and the name is on its way: shown as typed until the board has it.
 *
 * `NotSaved`: the board refused these words because someone else's name came first. They stay in
 * the field, and the page says so, until the person changes them and leaves the field (they have
 * been told, so that rename goes against the name held then) or clears the field.
 */
const Naming = Schema.Union([
	Schema.TaggedStruct("Typing", { words: Schema.String, saw: Schema.String }),
	Schema.TaggedStruct("Sent", { words: Schema.String }),
	Schema.TaggedStruct("NotSaved", { words: Schema.String }),
])
type Naming = typeof Naming.Type

/**
 * The words now typed. The first of them are typed over the name held then, or over the name on
 * its way when the board has not answered for it yet; words not saved are still not saved.
 */
export const typedOver = (naming: Naming | null, words: string, held: string): Naming => {
	if (naming === null) {
		return { _tag: "Typing", words, saw: held }
	}
	switch (naming._tag) {
		case "Typing": {
			return { ...naming, words }
		}
		case "Sent": {
			return { _tag: "Typing", words, saw: naming.words }
		}
		case "NotSaved": {
			return { _tag: "NotSaved", words }
		}
	}
}

/** What a rename says the name was; see `Naming`. */
export const nameWas = (naming: Naming | null, held: string): string =>
	naming?._tag === "Typing" ? naming.saw : held

/** Whether a name typed would be lost to a reload: typed and not sent, on its way, or refused. */
const nameUnsent = (naming: Naming | null): boolean =>
	naming !== null &&
	(naming._tag !== "Typing" || (naming.words.trim() !== "" && naming.words.trim() !== naming.saw))

/** Said while a name the board refused is still in the field. */
export const NAME_NOT_SAVED =
	"Someone changed this table's name while you were typing, and theirs is kept. Yours is still in the field, not saved. To replace theirs, change yours and leave the field. To show theirs, empty the field and leave it."

const Layout = Schema.Literals(["grid", "board"])

/** The board's column for rows with no status yet. */
const NO_STATUS = ""

/** A status field's board: a column for each of its choices, after one for rows with none. */
const boardColumns = (
	status: TableField,
	rows: ReadonlyArray<DataRow>,
	title: TableField | undefined,
	person: TableField | undefined,
	people: ReadonlyArray<{ email: string; name: string }>,
): ReadonlyArray<BoardColumn> => {
	const names = new Map(people.map((each) => [each.email, each.name]))
	const cardOf = (row: DataRow): BoardCard => {
		const who = person === undefined ? undefined : row.cells[person.id]
		const name = typeof who === "string" ? names.get(who) : undefined
		return {
			id: row.id,
			href: rowHref(row.id),
			title:
				title === undefined ? "Untitled" : String(shown(row.cells[title.id]) ?? "") || "Untitled",
			...(typeof who === "string" && name !== undefined
				? { person: { _tag: "One" as const, id: who, name } }
				: {}),
		}
	}
	const known = new Set(status.choices.map((choice) => choice.name))
	const valueOf = (row: DataRow) => {
		const value = row.cells[status.id]
		return typeof value === "string" && known.has(value) ? value : NO_STATUS
	}
	return [
		{ value: NO_STATUS, label: `No ${status.name.toLowerCase()}` },
		...choiceOptions(status.choices),
	].map((column) => ({
		...column,
		cards: rows.flatMap((row) => (valueOf(row) === column.value ? [cardOf(row)] : [])),
		more: false,
	}))
}

/** A column menu's way to the colours of its choices. */
const CHOICE_COLORS = { id: "choice-colors", label: "Choice colors" }

/** A column menu's sorts, by the action's id: each orders the rows of the view, for everyone. */
const SORT_ASCENDING = { id: "sort-ascending", label: "Sort ascending" }
const SORT_DESCENDING = { id: "sort-descending", label: "Sort descending" }
const CLEAR_SORT = { id: "clear-sort", label: "Clear sort" }

/**
 * Find: every row, or those with the words in any cell. Its field is open while Filtered, even with
 * no words yet. This page's alone; the filters on columns are the view's (table/Filters.ts), and a
 * row is shown when both let it through.
 */
const RowFilter = Schema.Union([
	Schema.TaggedStruct("Unfiltered", {}),
	Schema.TaggedStruct("Filtered", { words: Schema.String }),
]).pipe(Schema.withDecodingDefaultKey(Effect.succeed({ _tag: "Unfiltered" as const })))
type RowFilter = typeof RowFilter.Type

const UNFILTERED: RowFilter = { _tag: "Unfiltered" }

/** The filter's words, trimmed and lowercased, or null when they narrow nothing. */
const wordsOf = (filter: RowFilter): string | null => {
	if (filter._tag === "Unfiltered") {
		return null
	}
	const words = filter.words.trim().toLowerCase()
	return words === "" ? null : words
}

/** A view's filters and its table's live columns, as the filters' steps read them. */
const filteredOf = (table: DataTable, asked: string | undefined): Filtered =>
	filteredBy(shownView(table, asked), table.fields)

/** A column menu's grouping, by the action's id: the rows under each of its choices. */
const GROUP_BY = { id: "group-by", label: "Group by this column" }
const UNGROUP = { id: "ungroup", label: "Ungroup" }

/** The kinds a table's rows group by: the ones whose cells hold one of a few values. */
const GROUPABLE: ReadonlySet<TableField["kind"]> = new Set([
	"choice",
	"status",
	"person",
	"checkbox",
	"link",
])

/**
 * A column's menu: its sorts (Clear sort on the column sorted), its grouping on a column with
 * choices (Ungroup on the column grouped), then rename and retire.
 */
const columnActionsFor = (
	{ sort, groupBy }: Pick<ReturnType<typeof arranged>, "sort" | "groupBy">,
	columns: ReadonlyArray<string>,
	groupable: ReadonlyArray<string>,
	/** the columns whose cells hold choices */
	chosen: ReadonlyArray<string>,
) => [
	SORT_ASCENDING,
	SORT_DESCENDING,
	...(sort.some(({ key }) => columns.includes(key))
		? [{ ...CLEAR_SORT, columns: sort.map(({ key }) => key) }]
		: []),
	...(groupable.length === 0
		? []
		: groupBy !== null && groupable.includes(groupBy)
			? [
					{ ...UNGROUP, columns: [groupBy] },
					...(groupable.length > 1
						? [{ ...GROUP_BY, columns: groupable.filter((each) => each !== groupBy) }]
						: []),
				]
			: [{ ...GROUP_BY, columns: [...groupable] }]),
	...(chosen.length === 0 ? [] : [{ ...CHOICE_COLORS, columns: [...chosen] }]),
	...COLUMN_ACTIONS,
]

/**
 * What a row's cells say, as one lowercased text the filter's words are looked for in: its words,
 * numbers and dates as shown, a choice's name, and a person's name and address.
 */
const rowText = (
	row: DataRow,
	fields: ReadonlyArray<TableField>,
	people: ReadonlyArray<{ email: string; name: string }>,
	prefix: string,
): string =>
	fields
		.flatMap((field) => {
			const cell = row.cells[field.id]
			if (typeof cell === "object" && cell !== null) {
				return [linkSaid(cell, row.links, prefix)]
			}
			const value = shown(cell)
			if (value === null) {
				return []
			}
			const said = String(value)
			return field.kind === "person"
				? [said, people.find((each) => each.email === said)?.name ?? ""]
				: [said]
		})
		.join("\n")
		.toLowerCase()

/**
 * The field form: shut, adding a field (its name, its kind, and a choice field's choices,
 * separated by commas), renaming one, or either sent to the board and not answered yet. A rename
 * has a name and nothing else to choose. A sent form sends nothing more, and closing it drops
 * nothing: what it sent is on its way. Or the colours of a column's choices: each is sent as it is
 * picked, with the ones picked before it, so two picked quickly both stand.
 */
const FieldForm = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	AddingField,
	RenamingField,
	Schema.TaggedStruct("Coloring", {
		field: Schema.String,
		picked: Schema.Record(Schema.String, LabelColor),
	}),
	Schema.TaggedStruct("Sending", { sent: Schema.Union([AddingField, RenamingField]) }),
])
type FieldForm = typeof FieldForm.Type

/**
 * Pasting rows: the dialog is shut; open with the rows as written; open with those rows on their
 * way to the board; open with the rows the board refused, still written, and why (said in the
 * dialog until they are sent again); or shut again with what the paste started, said under the grid.
 */
const Paste = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Open", { text: Schema.String }),
	Schema.TaggedStruct("Sending", {
		text: Schema.String,
		/** the name of the import this send goes under, when it is these rows sent again */
		once: Schema.optional(Schema.String),
	}),
	Schema.TaggedStruct("Refused", {
		text: Schema.String,
		reason: Schema.String,
		/**
		 * The name the refused try went under, and the rows it sent: the workspace may have taken it
		 * though no answer came, so the same rows sent again go under it and are one import.
		 */
		again: Schema.optional(Schema.Struct({ once: Schema.String, text: Schema.String })),
	}),
	Schema.TaggedStruct("Undoing", { id: Schema.String }),
	Schema.TaggedStruct("Sent", { note: Schema.String, undo: Schema.optional(Schema.String) }),
])
type Paste = typeof Paste.Type

/** Said under the grid when a paste comes back from history while it was on its way. */
export const MAY_BE_PASTED = "The paste may have been added. Look at the rows before pasting again."

/**
 * A paste after Back, forward or a reload: one on its way is said, since its rows may be in. The
 * rest are at rest already: a refused paste comes back with its rows and why, to send again.
 */
export const pasteAtRest = (paste: Paste): Paste => {
	switch (paste._tag) {
		case "Undoing": {
			return { _tag: "Sent", undo: paste.id, note: "Check whether the paste was taken back." }
		}
		case "Sending": {
			return { _tag: "Sent", note: MAY_BE_PASTED }
		}
		case "Shut":
		case "Open":
		case "Refused":
		case "Sent": {
			return paste
		}
	}
}

const SHUT = { _tag: "Shut" } as const

/** The rows as written in the paste dialog, or null when it is shut. */
const pasteText = (paste: Paste): string | null => {
	switch (paste._tag) {
		case "Open":
		case "Sending":
		case "Refused": {
			return paste.text
		}
		case "Shut":
		case "Undoing":
		case "Sent": {
			return null
		}
	}
}

const TablePageMessage = UiSchema.TaggedEnum({
	/** a link cell's menu opened, or what is typed in it changed */
	AskedLinks: { query: Schema.String },
	Edited: {
		request: Schema.String,
		item: Schema.String,
		key: Schema.String,
		value: Schema.Unknown,
		/** what the cell showed as its editor opened; see `wasOf` */
		before: Schema.optional(Schema.Unknown),
	},
	Settled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** `yours`: what this person had written, which the board did not take */
	Overtaken: { request: Schema.String, yours: Schema.Unknown },
	/** a cell's row or column went before what was typed in it was kept */
	CellLost: { request: Schema.String, lost: LostCell },
	AskedRow: { title: Schema.optional(Schema.String) },
	/** lines pasted past the last row: each is a new row, its cells by column */
	AskedRows: {
		rows: Schema.Array(Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.Unknown }))),
	},
	MadeRows: GridReply.fields,
	RetryRows: {},
	DiscardRows: {},
	/**
	 * Enter in the table's name: a name has one line, and Enter never makes a row. The first row's
	 * first cell is next; with no rows the field is left, which keeps the name.
	 */
	EnteredTitle: { first: Schema.NullOr(Schema.String) },
	/** an item of the bar's More menu, by its value */
	ClickedArchive: {},
	ClickedRestore: {},
	/** the board answered an archive or a restore, and the page has read the table again: null when it took it */
	Archived: { reason: Schema.NullOr(Schema.String) },
	/** the table's name as it is being typed, and as it is left */
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	Renamed: { reason: Schema.NullOr(Schema.String) },
	/** the board kept someone else's name over the one sent: `words` is the one it did not take */
	NameOvertaken: { words: Schema.String },
	/** typing in the name paused: what is typed is saved, and stays in the field as typed */
	TitlePaused: {},
	/** the rename a pause sent was not kept: `was` is the name it was typed over again */
	TitleNotKept: { was: Schema.String, reason: Schema.String },
	/** who has the table open now, this person among them */
	Here: { people: Schema.Array(Schema.String) },
	/** a move away while the table is as it was made: it is removed first */
	Leaving: { attempt: Router.Attempt },
	Discarded: { attempt: Router.Attempt },
	MadeRow: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	AskedField: {},
	ColumnAction: { key: Schema.String, action: Schema.String },
	/** Enter on the form's Type: kept from the form, which only Add and Enter in a typed field send */
	PressedEnterOnType: {},
	/** Undo on the toast of a dropped field form: it opens again as it was let go */
	ReopenedField: { form: OpenForm },
	TypedName: { value: Schema.String },
	PickedKind: { value: Schema.String },
	TypedChoices: { value: Schema.String },
	SubmittedField: {},
	/** a colour picked for one of the choices of the column the form is open on */
	PickedColor: { name: Schema.String, color: Schema.String },
	ClosedField: {},
	Restored: { field: Schema.String },
	FieldDone: { reason: Schema.NullOr(Schema.String) },
	ChangedView: { view: View },
	/** columns moved, widened, hidden or shown, for everyone */
	Arranged: { changes: Schema.Array(ViewChange) },
	/** the board answered one of those: null when it took it */
	ArrangedDone: { reason: Schema.NullOr(Schema.String) },
	/** Find pressed: its field opens with the caret in it */
	OpenedFind: {},
	TypedFind: { words: Schema.String },
	/** Clear find, or Escape in its field: its words hold no row back */
	ClearedFind: {},
	/** Filter pressed, F, or the pills' +: the menu of columns */
	OpenedFilter: {},
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	/** a column, or a choice of the one being filtered */
	PickedFilter: { value: Schema.String },
	/** a pill's choices, opened again */
	ReopenedFilter: { filter: Schema.String },
	/** a filter asked another way, or compared with something else */
	AskedFilter: { filter: ViewFilter, op: FilterOp },
	/** words typed in a filter's field, before it is left */
	TypedFilterValue: { filter: Schema.String, text: Schema.String },
	ValuedFilter: { filter: ViewFilter },
	RemovedFilter: { filter: Schema.String },
	ClearedFilters: {},
	OpenedRow: { item: Schema.String },
	/** the grid's Archive (from its bar or Delete) or Restore on the picked rows */
	AskedArchiveRows: { items: Schema.Array(Schema.String), archived: Schema.Boolean },
	/** the board answered the rows' archive or restore: `count` sent, refused with why or not */
	RowsArchived: {
		ids: Schema.Array(Schema.String),
		archived: Schema.Boolean,
		reason: Schema.NullOr(Schema.String),
	},
	/** More's Show archived rows, or Hide archived rows */
	ToggledArchivedRows: {},
	ClickedCsv: {},
	CsvSaved: { reason: Schema.NullOr(Schema.String) },
	ChoseLayout: { layout: Layout },
	MovedCard: { item: Schema.String, field: Schema.String, to: Schema.String },
	/** Show more rows, or the page reading on by itself */
	AskedMore: { of: Schema.Literals(["rows", "archivedRows"]) },
	OpenedPaste: {},
	TypedPaste: { value: Schema.String },
	ClosedPaste: {},
	SubmittedPaste: {},
	PasteStarted: {
		count: Schema.Int,
		error: Schema.NullOr(Schema.String),
		left: Schema.String,
		import: Schema.NullOr(Schema.String),
		/** the name this try went under (see `Paste` Refused) */
		attempt: Schema.optional(Schema.String),
	},
	ClickedUndoPaste: { import: Schema.String },
	UndidPaste: {
		id: Schema.String,
		undone: Schema.Int,
		left: Schema.Int,
		reason: Schema.NullOr(Schema.String),
	},
})

const NARROW_PAGE = "@container page (max-width: 759px)"

/** The table's name, where Enter leaves it when there is no row to go on to. */
const TitleField = Html.ref("TablePage.title", "textarea")

/** Find's field, which takes the caret as Find opens it. */
const FindField = Html.ref("TablePage.find", "input")

/** The column form's name, which takes the caret each time the form opens. */
const ColumnName = Html.ref("TablePage.columnName", "input")

/**
 * Which rows the grid draws: the live ones, or the archived ones after them as well, dimmed and
 * read-only, each with its page and Restore. A page kept by an earlier build has none: the live.
 */
const RowsShown = Schema.Literals(["live", "withArchived"]).pipe(
	Schema.withDecodingDefaultKey(Effect.succeed("live" as const)),
)

/** The grid's action on the rows picked by their numbers: in its bar, and on Delete. */
const ARCHIVE_ROWS = { id: "archive", label: "Archive", key: "Delete" }

/** The grid's action on the archived rows picked: in its bar, in Archive's place. */
const RESTORE_ROWS = { id: "restore", label: "Restore" }

/**
 * What a press of Undo on a rows toast sends, by table and by what was done: `onToastAction` on the
 * table's page hears it and does the other.
 */
const rowsUndoEvent = (table: string, archived: boolean) =>
	`table-rows-${archived ? "archived" : "restored"}:${table}`

/** The toast once picked rows are archived or restored, with Undo, or why they could not all be. */
const rowsArchivedToast = (
	table: string,
	ids: ReadonlyArray<string>,
	archived: boolean,
	reason: string | null,
) =>
	reason === null
		? {
				id: "rows:archived",
				title: `${archived ? "Archived" : "Restored"} ${plural(ids.length, "row")}`,
				variant: "success" as const,
				action: { label: "Undo", event: rowsUndoEvent(table, archived), detail: ids },
			}
		: {
				id: "rows:archived",
				title: archived ? "Couldn't archive every row" : "Couldn't restore every row",
				description: reason,
				variant: "danger" as const,
			}

/** The bar's More menu: what each item says. */

/** Said on an archived table's page, beside Restore. */
export const TABLE_ARCHIVED = archivedWords("table")

const styles = stylex.create({
	// the gutter a record's page has (RecordPage.ts): the grid takes the page's full width inside it
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		flexGrow: 1,
		minHeight: 0,
		paddingBlock: { default: "40px 16px", [NARROW_PAGE]: "24px 12px" },
		paddingInline: { default: 56, [NARROW_PAGE]: 16 },
	},
	grid: { flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: space.sm },
	// the views at the start and what narrows or arranges them at the end, wrapping where it is narrow
	bar: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
	filters: { display: "flex", alignItems: "center", gap: space.sm },
	filterField: { maxWidth: 280 },
	filterCount: { color: color.muted, fontSize: font.sm },
	foot: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.sm },
	retired: { color: color.muted, fontSize: font.sm },
	form: { display: "flex", flexDirection: "column", gap: space.md },
	said: { margin: 0, color: color.muted, fontSize: font.base },
})

/**
 * What leaving the page may do to a table still as it was made. `alone`: nobody else has had it
 * open since this page did, so it is removed. `shared`: someone else came, and it is kept for good.
 * `discarding`: it is being removed, and the move goes on when the board has answered.
 */
const Leave = Schema.Literals(["alone", "shared", "discarding"])

/** Whether the table is looked at and not changed: it is archived, or its reader only looks. */
const isLocked = (table: DataTable, from: Looks): boolean => table.archived || lookingOf(from)

/**
 * A table as it was made: still "Untitled table" with nothing typed for a name, at the top, no
 * rows, only the field it was made with, and nobody else on it meanwhile. Leaving it removes it.
 */
const asMade = (
	table: DataTable,
	rows: number,
	model: { readonly title: Naming | null; readonly leave: typeof Leave.Type },
): boolean =>
	!table.archived &&
	table.home === null &&
	table.title === UNTITLED_TABLE &&
	model.title === null &&
	model.leave === "alone" &&
	rows === 0 &&
	table.fields.length <= 1

/** Find, beside Filter: once pressed, a field whose words keep the rows with them in any cell. */
const findBar = (h: Html.H<typeof TablePageMessage.Type>, filter: RowFilter) => {
	if (filter._tag === "Unfiltered") {
		const trigger = toolbarTrigger(false)
		return h.button
			.attrs({
				type: "button",
				...sx(
					...buttonStyle({ size: trigger.size, emphasis: trigger.emphasis }),
					menuTriggerStyle.quiet,
				),
			})
			.on("click", TablePageMessage.OpenedFind())
			.children(FrameIcon(h, "search"), "Find")
	}
	return h.div.attrs(sx(styles.filters)).children(
		Input(h)
			.ref(FindField)
			.attrs({
				type: "search",
				"aria-label": "Find rows",
				placeholder: "Find rows…",
				...sx(styles.filterField),
			})
			.value(filter.words)
			.on("input", ({ value }) => TablePageMessage.TypedFind({ words: value }))
			// Escape lets the words go, as Clear find does
			.on("keydown", ({ key }) => (key === "Escape" ? TablePageMessage.ClearedFind() : undefined)),
		Button(h, { size: "sm", emphasis: "ghost" })
			.on("click", TablePageMessage.ClearedFind())
			.children("Clear find"),
	)
}

/**
 * Whether what the page shows is about the whole table: rows narrowed, sorted, grouped, or counted in
 * a board's columns. A row just made goes last, so the rows are read until it is there too.
 */
const readsWhole = (
	table: DataTable,
	asked: { readonly view?: string | undefined; readonly layout: typeof Layout.Type | null },
	model: { readonly filter: RowFilter; readonly focus: string | null },
	rows: ReadonlyArray<DataRow>,
): boolean => {
	const view = shownView(table, asked.view)
	return (
		wordsOf(model.filter) !== null ||
		filteredOf(table, asked.view).filters.length > 0 ||
		view.sort.length > 0 ||
		view.group !== null ||
		((asked.layout ?? view.layout) === "board" &&
			table.fields.some((field) => !field.retired && field.kind === "status")) ||
		(model.focus !== null && !rows.some((row) => row.id === model.focus))
	)
}

/** A table's page: its rows in a grid. */
export const TablePage = Html.component({
	name: "TablePage",
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** the view in the address (`?view=`); the table's first when absent */
		view: Schema.optional(Schema.String),
		/** the layout in the address (`?layout=`), over the view's own */
		layout: Schema.NullOr(Layout),
	}),
	model: Schema.Struct({
		view: Schema.NullOr(View),
		outcomes: Schema.Array(Outcome),
		focus: Schema.NullOr(Schema.String),
		/** how many times Enter in the name has sent the reader on to the first row */
		focusAsks: Schema.Int,
		/** the row sent to opens its name ready to type: one just made does, one Enter went down to does not */
		focusEdit: Schema.Boolean,
		/** the rows a paste made, for the grid's Undo: each set of them is an ask more */
		retryRows: Schema.NullOr(GridAttempt),
		addingRows: Schema.Boolean,
		madeRows: Schema.Struct({ asks: Schema.Int, items: Schema.Array(Schema.String) }),
		/** the field form. It and the paste dialog are each over the page: one is open at a time */
		form: FieldForm,
		error: Schema.NullOr(Schema.String),
		paste: Paste,
		/** the name typed and not kept by the board; null shows the table's own */
		title: Schema.NullOr(Naming),
		/** whether leaving may remove the table, should it still be as it was made */
		leave: Leave,
		/** the page's own archive or restore, while it is on its way */
		archiving: ArchivingField,
		/** the rows the page's own archive sent, left out until the rows are read again */
		rowsArchiving: ArchivingManyField,
		/** the live rows alone, or the archived ones too */
		rowsShown: RowsShown,
		/** the words looked for in the rows, on this page */
		filter: RowFilter,
		/** the Filter menu, and a filter not finished; those kept are the table's */
		filtering: Filtering.pipe(Schema.withDecodingDefaultKey(Effect.succeed(notFiltering("")))),
		/** what is typed in a link cell's menu; null until one is opened */
		linking: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: TablePageMessage,
	// Back, forward and a reload start no call again
	restore: (model) => ({
		...model,
		paste: pasteAtRest(model.paste),
		archiving: AS_READ,
		rowsArchiving: AS_READ,
	}),
	queries: {
		preferences: ownKeysQuery,
		table: { query: TableOf, args: ({ props }) => ({ id: props.id }) },
		rows: { query: RowsOf, args: ({ props }) => ({ table: props.id }) },
		// read only while they are shown
		archivedRows: {
			query: ArchivedRowsOf,
			args: ({ props, model }) =>
				model.rowsShown === "withArchived" ? { table: props.id } : undefined,
		},
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// what a link cell may link to, read once one's menu is opened: as "@" offers where words are
		// written, and the rows of tables too
		mentioned: {
			query: Issues,
			args: ({ model }) => issuesNamed(model.linking),
			debounce: "150 millis",
		},
		docs: { query: Docs, args: ({ model }) => docsNamed(model.linking) },
		projects: {
			query: Projects,
			args: ({ model }) => (model.linking === null ? undefined : {}),
		},
		found: {
			query: Everything,
			args: ({ model }) =>
				model.linking === null || model.linking.trim() === ""
					? undefined
					: { text: model.linking.slice(0, 200), take: 5 },
			debounce: "150 millis",
		},
	},
}).make({
	init: () => ({
		view: null,
		outcomes: [],
		focus: null,
		focusAsks: 0,
		focusEdit: false,
		retryRows: null,
		addingRows: false,
		madeRows: { asks: 0, items: [] },
		form: SHUT,
		error: null,
		paste: SHUT,
		title: null,
		leave: "alone",
		archiving: AS_READ,
		rowsArchiving: AS_READ,
		rowsShown: "live",
		filter: UNFILTERED,
		filtering: notFiltering(""),
		linking: null,
	}),
	subscriptions: ($) => {
		const table = Option.getOrUndefined(stillOpen($.queries.table))
		const rows = Option.getOrUndefined(stillOpen($.queries.rows))
		const archivedRows = Option.getOrUndefined(stillOpen($.queries.archivedRows))
		return [
			// this page is on the table while it shows it, and hears who else is
			table !== undefined &&
				!table.archived &&
				Subscription.make("here", table.id, () =>
					Stream.unwrap(
						Effect.map(Effect.service(Presence), (presence) => presence.on(table.id)),
					).pipe(Stream.map((people) => TablePageMessage.Here({ people }))),
				),
			// a table pressed into being and left as it was is removed on the way out
			table !== undefined &&
				rows !== undefined &&
				asMade(table, rows.items.length, $.model) &&
				Router.blocked(`table:${table.id}`, (attempt) => TablePageMessage.Leaving({ attempt })),
			// what answers about the whole table reads the rest of it, a page after another
			...(["rows", "archivedRows"] as const).map((of) => {
				const list = of === "rows" ? rows : archivedRows
				return (
					table !== undefined &&
					list !== undefined &&
					readsWhole(table, $.props, $.model, rows?.items ?? []) &&
					readsOn(rowsRead(list)) &&
					Subscription.make(`read-on:${of}`, String(list.pages.length), () =>
						Stream.succeed(TablePageMessage.AskedMore({ of })),
					)
				)
			}),
			// a name typed in is saved when typing pauses, not only when its field is left
			$.model.title?._tag === "Typing" &&
				saveAfterPause("table-title", $.model.title.words, () => TablePageMessage.TitlePaused()),
			// and at once when the page is hidden
			$.model.title?._tag === "Typing" && whenHidden(TablePageMessage.TitlePaused()),
			// and a reload or a closed tab is asked about while it is not kept
			nameUnsent($.model.title) && Subscription.make("table-title-leave", "", () => leavePrompt),
			// Undo on the toast of rows archived or restored here does the other
			onToastAction(rowsUndoEvent($.props.id, true), (ids) =>
				TablePageMessage.AskedArchiveRows({ items: ids, archived: false }),
			),
			onToastAction(rowsUndoEvent($.props.id, false), (ids) =>
				TablePageMessage.AskedArchiveRows({ items: ids, archived: true }),
			),
			// F opens the filter, as on a list of issues: a cell's own keys come first where one has focus
			table !== undefined &&
				!table.archived &&
				pageKeys(
					ownPresses(ownKeysOf($), [{ ...FILTER_KEY, message: TablePageMessage.OpenedFilter() }]),
				),
			// Undo on the toast of a dropped field form opens it again
			onToastAction(formUndoEvent($.props.id), ([written]) =>
				Option.match(readForm(written), {
					onNone: () => undefined,
					onSome: (form) => TablePageMessage.ReopenedField({ form }),
				}),
			),
		]
	},
	update: ($, message) => {
		const table: DataTable | undefined = Option.getOrUndefined(stillOpen($.queries.table))
		const fieldDone = Command.match({
			onSuccess: () => TablePageMessage.FieldDone({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				TablePageMessage.FieldDone({ reason: failureText(failure) }),
		})
		// shown at once, sent once: see Archiving.ts
		const archive = (archived: boolean) => {
			const to = archivingTo($.model.archiving, $.props.id, archived)
			return to === null
				? $.model
				: $.evolve({ error: null, archiving: to }).run(
						ArchiveTable.make({ id: $.props.id, archived }).pipe(
							Command.match({
								onSuccess: () => TablePageMessage.Archived({ reason: null }),
								onFailure: (failure) => TablePageMessage.Archived({ reason: failureText(failure) }),
							}),
							Command.afterRefetch(READ_BACK),
						),
					)
		}
		const arrange = (changes: ReadonlyArray<ViewChange>) =>
			$.evolve({ error: null }).run(
				...changes.map((change) =>
					ChangeTableView.make({ table: $.props.id, change }).pipe(
						Command.match({
							onSuccess: () => TablePageMessage.ArrangedDone({ reason: null }),
							onFailure: (failure) =>
								TablePageMessage.ArrangedDone({ reason: failureText(failure) }),
						}),
					),
				),
			)
		const view = table === undefined ? undefined : shownView(table, $.props.view)
		const filtering = filteringOf($.model.filtering, view?.id ?? "")
		/** what is held of the filters, with this row among those kept shown while something narrows them */
		const keeping = (id: string): Filtering => ({
			...filtering,
			kept:
				wordsOf($.model.filter) === null &&
				(table === undefined || filteredOf(table, $.props.view).filters.length === 0)
					? []
					: [...filtering.kept.filter((each) => each !== id), id],
		})
		/** A step of the filters, as `step` works it out from the view as it is. */
		const filterTo = (step: (of: Filtered, filtering: Filtering) => FilterStep) => {
			if (table === undefined) {
				return $.evolve({})
			}
			const next = step(filteredOf(table, $.props.view), filtering)
			return arrange(next.changes).evolve({
				filtering: next.changes.length === 0 ? next.filtering : { ...next.filtering, kept: [] },
			})
		}
		/** How the rows are sorted or grouped, as the grid would say it, kept on the view. */
		const rearrange = (next: Partial<Pick<View, "sort" | "groupBy">>) => {
			const title = titleFieldOf(table?.fields ?? [])
			return arrange(
				view === undefined ? [] : columnChanges(view, title, { ...arranged(view, title), ...next }),
			)
		}
		const appendRows = (attempt: typeof GridAttempt.Type) =>
			$.evolve({ addingRows: true, error: null }).run(
				AddRows.make({ table: $.props.id, ...attempt }).pipe(
					Command.map((reply) => TablePageMessage.MadeRows(reply)),
				),
			)
		// no cell is left to hold it: the grid lets its change go, and a toast says the words
		const lostCell = (request: string, lost: LostCell) =>
			$.evolve({ outcomes: settled($.model.outcomes, { _tag: "Accepted", request }) })
				.run(RereadRows.make({ table: $.props.id }))
				.send(ToastProvider, lostCellToast(request, lost))
		return TablePageMessage.match(message, {
			AskedLinks: ({ query }) => $.evolve({ linking: query }),
			Edited: ({ request, item, key, value, before }) => {
				const write = writeOf({
					table,
					row: Option.getOrUndefined(stillOpen($.queries.rows))?.items.find(
						(each) => each.id === item,
					),
					key,
					value,
					before,
					prefix: prefixShown($.queries.me),
				})
				if (write._tag === "Refused") {
					return $.evolve({
						outcomes: settled($.model.outcomes, {
							_tag: "Refused",
							request,
							reason: write.reason,
						}),
					})
				}
				if (write._tag === "Gone") {
					return lostCell(request, write.lost)
				}
				const { was, now, yours, what } = write
				// an edited row stays shown while what narrows the rows is as it was
				return $.evolve({
					outcomes: settled($.model.outcomes, { _tag: "Pending", request }),
					filtering: keeping(item),
				}).run(
					sendCell({ table: $.props.id, id: item, was, now, yours, what }, (written) => {
						switch (written._tag) {
							case "Kept":
								return TablePageMessage.Settled({ request, reason: null })
							case "NotKept":
								return TablePageMessage.Settled({ request, reason: written.reason })
							case "Overtaken":
								return TablePageMessage.Overtaken({ request, yours })
							case "Gone":
								return TablePageMessage.CellLost({ request, lost: written.lost })
						}
					}),
				)
			},
			// someone else's write to the cell landed first: show theirs, and say so
			Overtaken: ({ request, yours }) =>
				$.evolve({
					outcomes: settled($.model.outcomes, {
						_tag: "Refused",
						request,
						reason: overtaken(cellOf(yours)),
					}),
				}).run(RereadRows.make({ table: $.props.id })),
			CellLost: ({ request, lost }) => lostCell(request, lost),
			Settled: ({ request, reason }) =>
				$.evolve({
					outcomes: settled(
						$.model.outcomes,
						reason === null ? { _tag: "Accepted", request } : { _tag: "Refused", request, reason },
					),
				}),
			AskedRow: ({ title }) => {
				const field = table === undefined ? undefined : titleFieldOf(table.fields)
				return $.evolve({ error: null }).run(
					AddRow.make({
						table: $.props.id,
						cells:
							field === undefined || title === undefined || title.trim() === ""
								? {}
								: { [field.id]: title },
					}).pipe(
						Command.match({
							onSuccess: (id) => TablePageMessage.MadeRow({ id, reason: null }),
							onFailure: (failure) =>
								TablePageMessage.MadeRow({ id: null, reason: failureText(failure) }),
						}),
					),
				)
			},
			AskedRows: ({ rows }) => {
				if ($.model.addingRows || $.model.retryRows !== null) {
					return $.model
				}
				const prefix = prefixShown($.queries.me)
				const made = rows.map((entries) => rowCellsOf({ table, entries, prefix }))
				if (made.length === 0) {
					return $.model
				}
				return made.every((cells) => cells !== undefined)
					? appendRows({ rows: made })
					: $.evolve({ error: ROWS_TOO_LONG })
			},
			RetryRows: () =>
				$.model.retryRows === null || $.model.addingRows ? $.model : appendRows($.model.retryRows),
			DiscardRows: () => ($.model.addingRows ? $.model : $.evolve({ retryRows: null })),
			MadeRows: ({ reason, ids, again }) =>
				$.evolve({
					error: reason,
					addingRows: false,
					retryRows: again,
					madeRows: (made) => (ids.length === 0 ? made : { asks: made.asks + 1, items: ids }),
				}),
			// a row made while filtered stays shown, whatever it holds, until what narrows the rows does
			MadeRow: ({ id, reason }) =>
				$.evolve(
					id === null
						? { error: reason }
						: { focus: id, filtering: keeping(id), focusAsks: (n) => n + 1, focusEdit: true },
				),
			EnteredTitle: ({ first }) =>
				first === null
					? $.run(HtmlCommand.blur(TitleField, () => Component.noop))
					: $.evolve({ focus: first, focusAsks: (n) => n + 1, focusEdit: false }),
			ClickedCsv: () =>
				table === undefined || view === undefined
					? $.model
					: $.run(
							DownloadTable.make({ id: table.id, schema: table.schema, view }).pipe(
								Command.match({
									onSuccess: () => TablePageMessage.CsvSaved({ reason: null }),
									onFailure: (failure) =>
										TablePageMessage.CsvSaved({ reason: failureText(failure) }),
								}),
							),
						),
			CsvSaved: ({ reason }) => $.evolve({ error: reason }),
			ClickedArchive: () => archive(true),
			ClickedRestore: () => archive(false),
			// archived or restored at once, and the reader stays: the page says which, as an issue's does
			Archived: ({ reason }) => $.evolve({ archiving: AS_READ, error: reason }),
			AskedField: () =>
				pasteText($.model.paste) === null
					? $.evolve({
							form: { _tag: "Adding", name: "", kind: "text", choices: "" },
							error: null,
						})
							// a form dropped before is not offered back once a new one is open
							.send(ToastProvider, closeToast(FORM_DROPPED))
							.run(HtmlCommand.focus(ColumnName, () => Component.noop))
					: $.model,
			ColumnAction: ({ key, action }) => {
				if (action === SORT_ASCENDING.id || action === SORT_DESCENDING.id) {
					return rearrange({
						sort: [{ key, direction: action === SORT_ASCENDING.id ? "asc" : "desc" }],
					})
				}
				if (action === GROUP_BY.id) {
					return rearrange({ groupBy: key })
				}
				if (action === UNGROUP.id) {
					return rearrange({ groupBy: null })
				}
				if (action === CLEAR_SORT.id) {
					return rearrange({ sort: [] })
				}
				const field =
					key === TITLE
						? table === undefined
							? undefined
							: titleFieldOf(table.fields)
						: table?.fields.find((each) => each.id === key)
				if (field === undefined) {
					return $.model
				}
				if (action === CHOICE_COLORS.id) {
					return pasteText($.model.paste) === null
						? $.evolve({ form: { _tag: "Coloring", field: field.id, picked: {} }, error: null })
						: $.model
				}
				if (action === "rename") {
					return pasteText($.model.paste) === null
						? $.evolve({
								form: { _tag: "Renaming", field: field.id, name: field.name },
								error: null,
							})
								.send(ToastProvider, closeToast(FORM_DROPPED))
								.run(
									// the caret in the name, all of it selected, so typing replaces it
									HtmlCommand.focus(ColumnName, () => Component.noop),
									HtmlCommand.select(ColumnName, () => Component.noop),
								)
						: $.model
				}
				return $.evolve({ error: null }).run(
					EditField.make({
						table: $.props.id,
						field: field.id,
						change: { retired: true },
					}).pipe(fieldDone),
				)
			},
			PressedEnterOnType: () => $.model,
			TypedName: ({ value }) =>
				$.model.form._tag === "Adding" || $.model.form._tag === "Renaming"
					? $.evolve({ form: { ...$.model.form, name: value } })
					: $.model,
			PickedKind: ({ value }) =>
				$.model.form._tag !== "Adding" || !Schema.is(AddedKind)(value)
					? $.model
					: $.evolve({ form: { ...$.model.form, kind: value } }),
			TypedChoices: ({ value }) =>
				$.model.form._tag === "Adding"
					? $.evolve({ form: { ...$.model.form, choices: value } })
					: $.model,
			PickedColor: ({ name, color }) => {
				const form = $.model.form
				const field =
					form._tag === "Coloring"
						? table?.fields.find((each) => each.id === form.field)
						: undefined
				if (form._tag !== "Coloring" || field === undefined || !Schema.is(LabelColor)(color)) {
					return $.model
				}
				const picked = { ...form.picked, [name]: color }
				return $.evolve({ form: { ...form, picked }, error: null }).run(
					EditField.make({
						table: $.props.id,
						field: field.id,
						change: { choices: withColors(field.choices, picked) },
					}).pipe(fieldDone),
				)
			},
			SubmittedField: () => {
				const form = $.model.form
				// its colours are sent as they are picked: Enter only closes it
				if (form._tag === "Coloring") {
					return $.evolve({ form: SHUT })
				}
				if (form._tag === "Shut" || form._tag === "Sending" || form.name.trim() === "") {
					return $.model
				}
				const name = form.name.trim()
				const sending = $.evolve({ form: { _tag: "Sending" as const, sent: form } })
				if (form._tag === "Renaming") {
					return sending.run(
						EditField.make({ table: $.props.id, field: form.field, change: { name } }).pipe(
							fieldDone,
						),
					)
				}
				return sending.run(
					AddField.make({
						table: $.props.id,
						field: newFieldOf(form),
					}).pipe(fieldDone),
				)
			},
			// Cancel and Escape (the dialog's onOpenChange) both: let go at once when nothing is in
			// the form; when something is, said in a toast whose Undo opens it again as it was
			ClosedField: () => {
				const form = $.model.form
				return form._tag === "Shut" ||
					form._tag === "Sending" ||
					form._tag === "Coloring" ||
					!formChanged(form, table?.fields ?? [])
					? $.evolve({ form: SHUT })
					: $.evolve({ form: SHUT }).send(
							ToastProvider,
							showToast(formDroppedToast($.props.id, form)),
						)
			},
			ReopenedField: ({ form }) =>
				$.evolve({ form, error: null })
					.send(ToastProvider, closeToast(FORM_DROPPED))
					.run(HtmlCommand.focus(ColumnName, () => Component.noop)),
			Restored: ({ field }) =>
				$.evolve({ error: null }).run(
					EditField.make({ table: $.props.id, field, change: { retired: false } }).pipe(fieldDone),
				),
			// the sent form shuts once the board takes it, and opens again as sent when it refuses; a
			// form closed or opened anew since is left as it is, and a refusal is said on the page
			FieldDone: ({ reason }) => {
				const form = $.model.form
				// a colour the board refused is not shown as picked
				if (form._tag === "Coloring" && reason !== null) {
					return $.evolve({ form: { ...form, picked: {} }, error: reason })
				}
				return form._tag !== "Sending"
					? $.evolve({ error: reason })
					: $.evolve(
							reason === null ? { form: SHUT, error: null } : { form: form.sent, error: reason },
						)
			},
			// a header pressed, dragged or widened: what moved is kept on the view, for everyone
			ChangedView: ({ view: next }) =>
				arrange(
					table === undefined || view === undefined
						? []
						: columnChanges(view, titleFieldOf(table.fields), next),
				).evolve({ view: { ...next, sort: [], groupBy: null } }),
			Arranged: ({ changes }) => arrange(changes),
			ArrangedDone: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
			OpenedFind: () =>
				$.evolve({
					filter:
						$.model.filter._tag === "Filtered" ? $.model.filter : { _tag: "Filtered", words: "" },
				}).run(focusOpened(FindField)),
			TypedFind: ({ words }) =>
				$.evolve({ filter: { _tag: "Filtered", words }, filtering: { ...filtering, kept: [] } }),
			ClearedFind: () => $.evolve({ filter: UNFILTERED, filtering: { ...filtering, kept: [] } }),
			// F is heard whoever reads it
			OpenedFilter: () =>
				lookingOf($)
					? $.model
					: $.evolve({
							filtering: { ...filtering, menu: TableFilterMenu.Fields({ query: "" }) },
						}),
			ClosedFilter: () => $.evolve({ filtering: { ...filtering, menu: TableFilterMenu.Closed() } }),
			TypedFilter: ({ query }) => {
				const { menu } = filtering
				return menu._tag === "Closed" || menu._tag === "Typing"
					? $.model
					: $.evolve({ filtering: { ...filtering, menu: { ...menu, query } } })
			},
			PickedFilter: ({ value }) => {
				const next = filterTo((of, held) => picked(of, held, value))
				// words or a number are typed in the new pill: the caret goes there
				return next.model.filtering.menu._tag === "Typing"
					? next.run(focusOpened(FilterValue))
					: next
			},
			ReopenedFilter: ({ filter }) =>
				$.evolve({
					filtering: { ...filtering, menu: TableFilterMenu.Values({ filter, query: "" }) },
				}),
			AskedFilter: ({ filter, op }) => filterTo((of, held) => askedBy(of, held, filter, op)),
			TypedFilterValue: ({ filter, text }) =>
				$.evolve({ filtering: { ...filtering, typing: { filter, text } } }),
			ValuedFilter: ({ filter }) => filterTo((of, held) => edited(of, held, filter)),
			RemovedFilter: ({ filter }) => filterTo((of, held) => removed(of, held, filter)),
			ClearedFilters: () => filterTo(cleared),
			// the view's own, for everyone; an address that said another lets go of it
			ChoseLayout: ({ layout }) =>
				table === undefined || view === undefined
					? $.model
					: arrange(view.layout === layout ? [] : [{ _tag: "LaidOut", view: view.id, layout }]).run(
							Router.replace(AppRoute, viewRoute(table.id, table.views, view.id)).pipe(
								Command.asNoop,
							),
						),
			OpenedRow: ({ item }) =>
				$.run(Router.push(AppRoute, AppRoute.Row({ params: { id: item } })).pipe(Command.asNoop)),
			// shown at once, sent once: see Archiving.ts
			AskedArchiveRows: ({ items, archived }) =>
				$.model.rowsArchiving._tag === "OnItsWay" || items.length === 0
					? $.model
					: $.evolve({ rowsArchiving: { _tag: "OnItsWay", ids: items } }).run(
							ArchiveRows.make({ table: $.props.id, ids: items, archived }).pipe(
								Command.match({
									onSuccess: () =>
										TablePageMessage.RowsArchived({ ids: items, archived, reason: null }),
									onFailure: (failure) =>
										TablePageMessage.RowsArchived({
											ids: items,
											archived,
											reason: failureText(failure),
										}),
								}),
								Command.afterRefetch(READ_BACK),
							),
						),
			RowsArchived: ({ ids, archived, reason }) =>
				$.evolve({ rowsArchiving: AS_READ }).send(
					ToastProvider,
					showToast(rowsArchivedToast($.props.id, ids, archived, reason)),
				),
			ToggledArchivedRows: () =>
				$.evolve({ rowsShown: $.model.rowsShown === "live" ? "withArchived" : "live" }),
			MovedCard: ({ item, field, to }) => {
				const row = Option.getOrUndefined(stillOpen($.queries.rows))?.items.find(
					(each) => each.id === item,
				)
				return row === undefined
					? $.model
					: $.evolve({ error: null }).run(
							SetCells.make({
								table: $.props.id,
								id: item,
								was: { [field]: row.cells[field] ?? null },
								now: { [field]: to === NO_STATUS ? null : to },
							}).pipe(fieldDone),
						)
			},
			// opening it takes down what the last paste said
			OpenedPaste: () =>
				$.model.form._tag === "Shut" ? $.evolve({ paste: { _tag: "Open", text: "" } }) : $.model,
			// a refusal stays said while the rows are mended, until they are sent again
			TypedPaste: ({ value }) =>
				$.model.paste._tag === "Open" || $.model.paste._tag === "Refused"
					? $.evolve({ paste: { ...$.model.paste, text: value } })
					: $.model,
			ClosedPaste: () => (pasteText($.model.paste) === null ? $.model : $.evolve({ paste: SHUT })),
			SubmittedPaste: () => {
				const paste = $.model.paste
				// only rows that are written and not already on their way are sent
				if ((paste._tag !== "Open" && paste._tag !== "Refused") || table === undefined) {
					return $.model
				}
				const { rows, unread } = pastedRows(paste.text, table.fields, prefixShown($.queries.me))
				const left = leftOutNote(unread)
				// the same rows as the try that got no good answer: that import, under its name
				const once =
					paste._tag === "Refused" && paste.again?.text === paste.text
						? paste.again.once
						: undefined
				return rows.length === 0
					? $.model
					: $.evolve({
							paste: { _tag: "Sending", text: paste.text, ...(once === undefined ? {} : { once }) },
						}).run(
							StartRowsImport.make({
								table: $.props.id,
								rows,
								...(once === undefined ? {} : { once }),
							}).pipe(
								Command.map(({ error, id, attempt }) =>
									TablePageMessage.PasteStarted({
										count: rows.length,
										error,
										left,
										import: id,
										attempt,
									}),
								),
							),
						)
			},
			PasteStarted: ({ count, error, left, import: started, attempt }) =>
				error === null
					? // begun, wherever the dialog is by now: its person is told
						$.evolve({
							paste: {
								_tag: "Sent",
								note: `${pastedNote(count)}${left === "" ? "" : ` ${left}`}`,
								...(started === null ? {} : { undo: started }),
							},
						})
					: // not begun: the rows are still written in the dialog, to send again, and why is
						// said there. A dialog shut meanwhile has it said on the page
						$.model.paste._tag === "Sending"
						? $.evolve({
								paste: {
									_tag: "Refused",
									text: $.model.paste.text,
									reason: error,
									...(attempt === undefined
										? {}
										: { again: { once: attempt, text: $.model.paste.text } }),
								},
							})
						: $.evolve({ error }),
			// the paste taken back: the rows it made that nobody has changed since, as one step
			ClickedUndoPaste: ({ import: started }) =>
				$.model.paste._tag === "Sent" && $.model.paste.undo === started
					? $.evolve({ paste: { _tag: "Undoing", id: started } }).run(
							UndoRowsImport.make({ table: $.props.id, id: started }).pipe(
								Command.match({
									onSuccess: ({ undone, left }) =>
										TablePageMessage.UndidPaste({ id: started, undone, left, reason: null }),
									onFailure: (failure) =>
										TablePageMessage.UndidPaste({
											id: started,
											undone: 0,
											left: 0,
											reason: failureText(failure),
										}),
								}),
							),
						)
					: $.model,
			UndidPaste: ({ id, undone, left, reason }) =>
				$.model.paste._tag !== "Undoing" || $.model.paste.id !== id
					? $.model
					: reason !== null
						? $.evolve({ paste: { _tag: "Sent", undo: id, note: reason } })
						: $.evolve({
								paste: {
									_tag: "Sent",
									note: `Took back ${undone.toLocaleString("en")} ${undone === 1 ? "row" : "rows"}.${left === 0 ? "" : ` ${left.toLocaleString("en")} changed since ${left === 1 ? "was" : "were"} left as ${left === 1 ? "it is" : "they are"}.`}`,
								},
							}),
			TypedTitle: ({ title }) =>
				table === undefined
					? $.model
					: $.evolve({ title: typedOver($.model.title, title, table.title) }),
			// the name is kept as the field is left: shown as typed until the board has it
			ChangedTitle: ({ title }) => {
				const to = title.trim()
				const naming = $.model.title
				// nothing, the name it has, or the one this page already sent: nothing more to send
				if (
					table === undefined ||
					to === "" ||
					to === table.title ||
					(naming?._tag === "Typing" && to === naming.saw)
				) {
					return $.evolve({ title: null })
				}
				return $.evolve({ title: { _tag: "Sent", words: to }, error: null }).run(
					RenameTable.make({
						id: table.id,
						was: nameWas($.model.title, table.title),
						title: to,
					}).pipe(
						Command.match({
							onSuccess: () => TablePageMessage.Renamed({ reason: null }),
							onFailure: (failure) =>
								failure._tag === "Refused" && failure.tag === "Changed"
									? TablePageMessage.NameOvertaken({ words: to })
									: TablePageMessage.Renamed({ reason: failureText(failure) }),
						}),
					),
				)
			},
			// a pause in typing saves the name too, and leaves the field as the person has it
			TitlePaused: () => {
				const naming = $.model.title
				if (naming?._tag !== "Typing" || table === undefined) {
					return $.model
				}
				const to = naming.words.trim()
				const was = naming.saw
				// not over someone else's newer name: leaving the field asks the board, which says so
				return to === "" || to === was || table.title !== was
					? $.model
					: $.evolve({ title: { ...naming, saw: to }, error: null }).run(
							RenameTable.make({ id: table.id, was, title: to }).pipe(
								Command.match({
									onSuccess: () => TablePageMessage.Renamed({ reason: null }),
									onFailure: (failure) =>
										failure._tag === "Refused" && failure.tag === "Changed"
											? TablePageMessage.NameOvertaken({ words: to })
											: TablePageMessage.TitleNotKept({ was, reason: failureText(failure) }),
								}),
							),
						)
			},
			TitleNotKept: ({ was, reason }) =>
				$.evolve({
					title: (naming) => (naming?._tag === "Typing" ? { ...naming, saw: was } : naming),
					error: `The table's name was not kept: ${reason}`,
				}),
			// kept: the table's own name is shown again, unless the person is typing on already
			Renamed: ({ reason }) =>
				$.evolve({
					title: (naming) => (reason === null && naming?._tag === "Typing" ? naming : null),
					error: reason === null ? $.model.error : `The table's name was not kept: ${reason}`,
				}),
			// theirs is kept and shown; the words refused stay in the field, or the newer ones if
			// the person has typed on since
			NameOvertaken: ({ words }) =>
				$.evolve({
					title: (naming) => ({
						_tag: "NotSaved",
						words: naming?._tag === "Typing" ? naming.words : words,
					}),
				}),
			Here: ({ people }) => {
				const mine = meOf($.queries.me)?.email
				return $.model.leave === "alone" && people.some((email) => email !== mine)
					? $.evolve({ leave: "shared" })
					: $.model
			},
			// the board decides: one anything was done with, or someone else's, is kept
			Leaving: ({ attempt }) =>
				table === undefined
					? $.run(Router.Retry.make({ attempt }).pipe(Command.asNoop))
					: $.evolve({ leave: "discarding" }).run(
							DiscardTable.make({ id: table.id }).pipe(
								Command.match({
									onSuccess: () => TablePageMessage.Discarded({ attempt }),
									onFailure: () => TablePageMessage.Discarded({ attempt }),
								}),
							),
						),
			Discarded: ({ attempt }) => $.run(Router.Retry.make({ attempt }).pipe(Command.asNoop)),
			AskedMore: ({ of }) => {
				const list =
					of === "rows"
						? Option.getOrUndefined(stillOpen($.queries.rows))
						: Option.getOrUndefined(stillOpen($.queries.archivedRows))
				const more = list?.more._tag
				return more === "Available" || more === "Failed" ? $.set($.model).loadMore(of) : $.model
			},
		})
	},
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(stillOpen(queries.table))?.title ?? "Table"),
	],
	view: keptDrawn((h, model) => {
		const read = Option.getOrUndefined(stillOpen(h.queries.table))
		// as the page shows it: archived at once, while its archive is on its way
		const table =
			read === undefined
				? undefined
				: { ...read, archived: archivedShown(model.archiving, read.id, read.archived) }
		if (table === undefined && refusedAs(h.queries.table, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-table", props: { what: "table" } })
		}
		if (table === undefined) {
			return Page(
				h,
				{ contained: true, trail: [{ label: "Docs", href: docsHref() }, { label: "Table" }] },
				h.div
					.attrs(sx(styles.body))
					.children(
						readFailed(h.queries.table)
							? NotLoaded(h, { key: "not-loaded", props: { what: "this table", page: true } })
							: PageLoading(h, "this table", LoadingShape.List()),
					),
			)
		}
		const looking = lookingOf(h)
		const locked = isLocked(table, h)
		const readOnly = lockedWords(h, "table", table.archived)
		const rowLocked = lockedWords(h, "row", true)
		const live = table.fields.filter((field) => !field.retired)
		const title = titleFieldOf(table.fields)
		const columns = live.filter((field) => field !== title)
		const view = shownView(table, h.props.view)
		const filtering = filteringOf(model.filtering, view.id)
		const people = peopleOf(h.queries.people).filter(isMember)
		const loaded = Option.getOrUndefined(stillOpen(h.queries.rows))
		const rows = (loaded?.items ?? []).filter((row) => !leaving(model.rowsArchiving, row.id))
		const prefix = prefixShown(h.queries.me)
		const linksFor = (field: TableField) =>
			linkOptions(
				field,
				[...(loaded?.items ?? []), ...archivedRows],
				h.queries,
				Option.getOrUndefined(stillOpen(h.queries.found))?.rows ?? [],
				model.linking,
				prefix,
			)
		// the archived rows, while shown: none on an archived table, whose rows went with it
		const archivedRows =
			model.rowsShown === "live" || table.archived
				? []
				: (Option.getOrUndefined(stillOpen(h.queries.archivedRows))?.items ?? []).filter(
						(row) => !leaving(model.rowsArchiving, row.id),
					)
		const properties = columns.map((field) => propertyOf(field, people, linksFor))
		// the rows that pass the table's filters and hold the words, and those kept shown meanwhile
		const words = wordsOf(model.filter)
		const filtered = filteredOf(table, view.id)
		const narrowed = words !== null || filtered.filters.length > 0
		const passesView = passesFilters(table.fields, filtered.filters)
		const passes = (row: DataRow) =>
			!narrowed ||
			filtering.kept.includes(row.id) ||
			((words === null || rowText(row, live, people, prefix).includes(words)) &&
				passesView(row.cells))
		const liveLeft = rows.filter(passes)
		const archivedLeft = archivedRows.filter(passes)
		// the order a connected agent is answered in too (RowsAsked.ts): unsorted, as they were read,
		// the archived ones last
		const left = [...liveLeft, ...archivedLeft]
		const called = {
			person: (email: string) => people.find((each) => each.email === email)?.name ?? email,
			prefix,
		}
		const inOrder =
			view.sort.length === 0 ? left : left.toSorted(rowOrder(table.fields, view.sort, called))
		const archivedRead =
			model.rowsShown === "live" || table.archived
				? undefined
				: Option.getOrUndefined(stillOpen(h.queries.archivedRows))
		const reading =
			loaded !== undefined && readsWhole(table, h.props, model, loaded.items)
				? readingOf([
						rowsRead(loaded),
						...(archivedRead === undefined ? [] : [rowsRead(archivedRead)]),
					])
				: null
		const said =
			reading === null
				? null
				: readingWords(reading, narrowed ? liveLeft.length + archivedLeft.length : null)
		// a sent form shows what it sent until the board answers
		const form =
			model.form._tag === "Sending"
				? model.form.sent
				: model.form._tag === "Coloring"
					? SHUT
					: model.form
		const coloring = model.form._tag === "Coloring" ? model.form : null
		const colored = table.fields.find((field) => field.id === coloring?.field)
		const retired = table.fields.filter((field) => field.retired)
		const written = pasteText(model.paste)
		const pasted =
			written === null || written.trim() === ""
				? null
				: pastedRows(written, table.fields, prefixShown(h.queries.me))
		// a table with a status field may be drawn as a board, a column for each of its choices
		const status = live.find((field) => field.kind === "status")
		const person = live.find((field) => field.kind === "person")
		const layout = h.props.layout ?? view.layout
		const asBoard = status !== undefined && layout === "board"
		// rows to read that the page is not reading by itself
		const offersMore =
			loaded !== undefined &&
			(loaded.more._tag === "Available" || loaded.more._tag === "Failed") &&
			reading?._tag !== "Going"
		// rows read so far are not all there are: the grid's foot says of how many
		const ofAll =
			offersMore && !narrowed && archivedRows.length === 0 ? (loaded.pages[0]?.total ?? null) : null
		// a quiet button, beside New row under the grid; a board has no New row, so it waits below it
		const paste = Button(h, { size: "sm", emphasis: "ghost" })
			.attrs({ title: "Paste rows copied from a spreadsheet" })
			.on("click", TablePageMessage.OpenedPaste())
			.children("Paste rows")
		return Page(
			h,
			{
				// its gutter answers the page's own width (NARROW_PAGE): the page is that container
				contained: true,
				trail: [
					{ label: "Docs", href: docsHref() },
					{
						// words the board refused are not the table's name: it goes by the one kept
						label:
							model.title === null || model.title._tag === "NotSaved"
								? table.title
								: model.title.words,
					},
				],
				// as a doc's bar: its link, and the rest behind one quiet More
				// the record's link and "…" stand beside the breadcrumb; the layout is the end of the bar
				actions: recordActions(h, "Table view", [
					// the layout is the view's, for everyone
					status !== undefined &&
						!locked &&
						SegmentedControl(h, {
							key: "layout",
							label: "Layout",
							size: "sm",
							value: layout,
							options: [
								{ value: "grid", label: "Grid" },
								{ value: "board", label: "Board" },
							],
							onChange: (value) =>
								TablePageMessage.ChoseLayout({ layout: value === "board" ? "board" : "grid" }),
						}),

					CopyLink(h, {
						key: `copy:${table.id}`,
						props: { href: tableHref(table.id), label: "Copy table link", of: table.title },
					}),
				]),
				beside: recordActions(h, "Table", [
					// archived or not, as every record's bar: Archive, or Restore, is in More
					recordMore(h, {
						key: `more:${table.id}`,
						follow: null,
						groups: [
							// the way back from a mistaken archive: the archived rows, each with Restore
							table.archived
								? []
								: [
										{
											value: "archived-rows",
											label:
												model.rowsShown === "live" ? "Show archived rows" : "Hide archived rows",
											does: TablePageMessage.ToggledArchivedRows(),
										},
									],
							locked
								? []
								: [{ runsOn: { on: "table", record: table.id } }, { automates: rowIn(table.id) }],
							[
								{
									value: "csv",
									label: "Download as CSV",
									does: TablePageMessage.ClickedCsv(),
								},
							],
							// put away with its doc, it comes back with that doc alone
							table.archivedWith !== null || looking
								? []
								: [
										table.archived
											? {
													value: "restore",
													label: "Restore table",
													does: TablePageMessage.ClickedRestore(),
												}
											: {
													value: "archive",
													label: "Archive table",
													does: TablePageMessage.ClickedArchive(),
												},
									],
						],
					}),
				]),
			},
			h.div.attrs(sx(styles.body)).children(
				// archived: said first, above the title, as on every record's page
				table.archived &&
					(table.archivedWith === null
						? ArchivedBanner(h, {
								what: "table",
								restore: { pressed: TablePageMessage.ClickedRestore() },
							})
						: ArchivedBanner(h, {
								what: "table",
								cameWith: `the archived doc ${table.archivedWith}`,
							})),
				visitNoted(h, table.id),
				// its name, written in place: a table just made waits for one
				h.textarea
					.ref(TitleField)
					.attrs({
						"aria-label": "Title",
						rows: "1",
						readonly: locked ? "" : undefined,
						...sx(record.field, record.title),
					})
					// only a table still as it was made, its rows read and none there: no rows read yet is
					// not no rows, and a table with a name keeps the keyboard where it was
					.onMount(
						NameFirst({
							unnamed: loaded !== undefined && !looking && asMade(table, rows.length, model),
						}),
					)
					.value(model.title?.words ?? table.title)
					.on("input", ({ value }) => TablePageMessage.TypedTitle({ title: value }))
					.on("change", ({ value }) => TablePageMessage.ChangedTitle({ title: value }))
					// Enter ends the name and goes on to the work: the first row's first cell, or out of
					// the field where there is none. A row is made by New row, never by Enter here
					.on(
						"keydown",
						({ key, shift, composing }) =>
							key !== "Enter" || shift || composing
								? undefined
								: TablePageMessage.EnteredTitle({ first: rows[0]?.id ?? null }),
						{ preventDefault: true },
					),
				// while the field form is open a refusal is said in the form, which covers this line
				model.retryRows !== null &&
					!model.addingRows &&
					InlineNotice(h, {
						tone: "danger",
						text: "The workspace didn’t confirm the new rows. Retrying won’t add them twice.",
						action: h.span.children(
							Button(h, { size: "sm" })
								.on("click", TablePageMessage.RetryRows())
								.children("Retry paste"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", TablePageMessage.DiscardRows())
								.children("Dismiss"),
						),
					}),
				model.error !== null &&
					form._tag === "Shut" &&
					coloring === null &&
					InlineNotice(h, { tone: "danger", text: model.error }),
				model.title?._tag === "NotSaved" &&
					InlineNotice(h, { tone: "danger", text: NAME_NOT_SAVED }),
				h.div.attrs(sx(styles.bar)).children(
					ViewTabs(h, {
						key: "views",
						props: {
							table: table.id,
							views: table.views,
							current: view.id,
							boards: status !== undefined,
							locked,
						},
					}),
					h.div.attrs(sx(styles.filters)).children(
						!locked &&
							filterButton(h, {
								shortcut: filterKey(ownKeysOf(h)),
								of: filtered,
								filtering,
								people,
								messages: {
									opened: TablePageMessage.OpenedFilter(),
									closed: TablePageMessage.ClosedFilter(),
									typed: (query) => TablePageMessage.TypedFilter({ query }),
									picked: (value) => TablePageMessage.PickedFilter({ value }),
								},
							}),
						findBar(h, model.filter),
						said !== null &&
							h.span.attrs({ role: "status", ...sx(styles.filterCount) }).children(said),
						!asBoard &&
							propertiesMenu(h, {
								columns: visibleFields(
									columns.map((field) => ({ ...field, key: field.id })),
									{ order: view.order },
								),
								view,
								disabled: locked,
								onChange: (changes) => TablePageMessage.Arranged({ changes }),
							}),
					),
				),
				filterPills(h, {
					of: filtered,
					filtering,
					people,
					fixed: locked,
					asked: (filter, op) => TablePageMessage.AskedFilter({ filter, op }),
					typed: (filter, text) => TablePageMessage.TypedFilterValue({ filter, text }),
					valued: (filter) => TablePageMessage.ValuedFilter({ filter }),
					removed: (filter) => TablePageMessage.RemovedFilter({ filter }),
					reopened: (filter) => TablePageMessage.ReopenedFilter({ filter }),
					added: TablePageMessage.OpenedFilter(),
					cleared: TablePageMessage.ClearedFilters(),
				}),
				asBoard
					? RecordBoard(h, {
							props: {
								ownKeys: ownKeysOf(h),
								label: table.title,
								fixed: locked,
								columns: boardColumns(status, liveLeft, title, person, people),
							},
							onEmit: only({
								Moved: ({ item, to }) => TablePageMessage.MovedCard({ item, field: status.id, to }),
								RequestedMore: () => TablePageMessage.AskedMore({ of: "rows" }),
							}),
						})
					: h.div.attrs(sx(styles.grid)).children(
							DataGrid(h, {
								key: "grid",
								props: {
									label: table.title,
									records: inOrder.map((row) => ({
										...itemOf(row, columns, title),
										...(row.archived && rowLocked !== undefined ? { locked: rowLocked } : {}),
									})),
									sorted: true,
									fields: properties,
									view: { ...model.view, ...arranged(view, title) },
									title: { label: title?.name ?? "Row", editable: title !== undefined },
									// rows are picked by their numbers, for the bar's Archive (or Delete)
									selectable: !locked,
									// showing or hiding the archived rows starts with nothing picked
									selectionScope: model.rowsShown,
									...(locked
										? {}
										: {
												actions:
													model.rowsShown === "live"
														? [ARCHIVE_ROWS]
														: [
																{ ...ARCHIVE_ROWS, items: rows.map((row) => row.id) },
																{ ...RESTORE_ROWS, items: archivedRows.map((row) => row.id) },
															],
											}),
									create: "New row",
									...(locked
										? {}
										: {
												addColumn: "Add a column",
												columnActions: columnActionsFor(
													arranged(view, title),
													[TITLE, ...columns.map((field) => field.id)],
													columns
														.filter((field) => GROUPABLE.has(field.kind))
														.map((field) => field.id),
													columns
														.filter((field) => field.choices.length > 0)
														.map((field) => field.id),
												),
											}),
									...(model.focus === null ? {} : { focusRecord: model.focus }),
									focusAsks: model.focusAsks,
									focusEdit: model.focusEdit,
									madeRows: model.madeRows,
									peek: "sheet",
									openable: true,
									...(ofAll === null ? {} : { total: ofAll }),
									resizable: !locked,
									movable: !locked,
									hideable: !locked,
									loading:
										(loaded === undefined && !readFailed(h.queries.rows)) ||
										(view.sort.length > 0 && reading?._tag === "Going"),
									// an archived table offers no New row, so its words do not send a person to one
									empty: emptyWords(
										h.queries.rows,
										"the rows",
										table.archived
											? { title: "This table has no rows." }
											: narrowed && rows.length + archivedRows.length > 0
												? // a filter that keeps nothing of rows that are there: say so, not that there are none
													reading?._tag === "Going"
													? { title: "No match so far", hint: "Still looking through the rows." }
													: reading?._tag === "Short"
														? {
																title: "No match so far",
																hint: "Not every row was looked through: Show more rows reads on.",
															}
														: {
																title: "No rows match",
																hint: "Change the filters or the words, or clear them.",
															}
												: {
														title: "No rows yet",
														...(looking ? {} : { hint: "Add one with New row." }),
													},
									),
									outcomes: model.outcomes,
									...(readOnly === undefined ? {} : { readOnly }),
									droppedNotice: DROPPED_TYPING,
								},
								onEmit: only({
									RequestedEdit: ({ request, item, key, value, before }) =>
										TablePageMessage.Edited({ request, item, key, value, before }),
									RequestedRows: ({ rows }) => TablePageMessage.AskedRows({ rows }),
									RequestedCreate: ({ title: typed }) =>
										TablePageMessage.AskedRow(typed === undefined ? {} : { title: typed }),
									RequestedOptions: ({ query }) => TablePageMessage.AskedLinks({ query }),
									RequestedAddColumn: () => TablePageMessage.AskedField(),
									RequestedColumnAction: ({ key, action }) =>
										TablePageMessage.ColumnAction({ key, action }),
									RequestedView: ({ view }) => TablePageMessage.ChangedView({ view }),
									RequestedOpen: ({ item }) => TablePageMessage.OpenedRow({ item }),
									RequestedArchive: ({ items, archived }) =>
										TablePageMessage.AskedArchiveRows({ items, archived }),
									RequestedAction: ({ action, items }) =>
										action === ARCHIVE_ROWS.id || action === RESTORE_ROWS.id
											? TablePageMessage.AskedArchiveRows({
													items,
													archived: action === ARCHIVE_ROWS.id,
												})
											: undefined,
								}),
								slots: { actions: paste },
							}),
						),
				model.paste._tag === "Undoing" &&
					InlineNotice(h, { tone: "info", text: "Taking the paste back…" }),
				model.paste._tag === "Sent" &&
					InlineNotice(h, {
						tone: "info",
						text: model.paste.note,
						...(model.paste.undo === undefined
							? {}
							: {
									action: Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", TablePageMessage.ClickedUndoPaste({ import: model.paste.undo }))
										.children("Undo paste"),
								}),
					}),
				((asBoard && !locked) || offersMore || (retired.length > 0 && !locked)) &&
					h.div.attrs(sx(styles.foot)).children(
						asBoard && !locked && paste,
						offersMore &&
							Button(h, { size: "sm" })
								.on("click", TablePageMessage.AskedMore({ of: "rows" }))
								.children("Show more rows"),
						!locked && retired.length > 0 && h.span.attrs(sx(styles.retired)).children("Retired:"),
						!locked &&
							retired.map((field) =>
								Button(h, { size: "sm", emphasis: "ghost" })
									.key(field.id)
									.attrs({ "aria-label": `Restore ${field.name}` })
									.on("click", TablePageMessage.Restored({ field: field.id }))
									.children(`${field.name}, restore`),
							),
					),
			),
			Dialog(h, {
				key: "paste",
				open: written !== null,
				onOpenChange: () => TablePageMessage.ClosedPaste(),
				title: "Paste rows",
				onSubmit: TablePageMessage.SubmittedPaste(),
				children: DialogBody(
					h,
					h.div.attrs(sx(styles.form)).children(
						h.p
							.attrs(sx(styles.said))
							.children(
								"Copy rows from a spreadsheet and paste them here. A first line with the fields' names says which column is which; without one, the columns go in the fields' order.",
							),
						Textarea(h)
							.attrs({ "aria-label": "Rows", rows: "10" })
							// the field's own value, as the form's name below: opened again it starts empty
							.value(written ?? "")
							.on("input", ({ value }) => TablePageMessage.TypedPaste({ value })),
						pasted?.conflict !== undefined &&
							InlineNotice(h, { tone: "danger", text: pasted.conflict }),
						pasted !== null &&
							pasted.conflict === undefined &&
							h.p
								.attrs(sx(styles.said))
								.children(
									`${pasted.rows.length.toLocaleString("en")} ${pasted.rows.length === 1 ? "row" : "rows"} into ${pasted.columns.map((field) => field.name).join(", ") || "no columns"}${pasted.unknown.length === 0 ? "" : `; left out: ${pasted.unknown.join(", ")}`}.`,
								),
						pasted !== null &&
							pasted.unread.length > 0 &&
							InlineNotice(h, { tone: "warning", text: unreadPreview(pasted.unread) }),
						// a refused paste is said in the dialog: the page's own line is behind it
						model.paste._tag === "Refused" &&
							InlineNotice(h, { tone: "danger", text: model.paste.reason }),
					),
				),
				footer: [
					Button(h, { emphasis: "ghost" })
						.on("click", TablePageMessage.ClosedPaste())
						.children("Cancel"),
					Button(h, { tone: "primary", type: "submit" })
						.attrs({
							disabled:
								pasted === null || pasted.rows.length === 0 || model.paste._tag === "Sending"
									? ""
									: undefined,
						})
						.children("Bring them in"),
				],
			}),
			Dialog(h, {
				key: "colors",
				open: coloring !== null && colored !== undefined,
				onOpenChange: () => TablePageMessage.ClosedField(),
				title: `Colors of ${colored?.name ?? "the choices"}`,
				size: "sm",
				onSubmit: TablePageMessage.SubmittedField(),
				children: DialogBody(
					h,
					h.div
						.attrs(sx(styles.form))
						.children(
							coloring !== null &&
								colored !== undefined &&
								choiceColorList(h, withColors(colored.choices, coloring.picked), (name, color) =>
									TablePageMessage.PickedColor({ name, color }),
								),
							model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
						),
				),
				footer: [Button(h, { tone: "primary", type: "submit" }).children("Done")],
			}),
			columnForm(h, {
				form,
				error: model.error,
				name: ColumnName,
				closed: TablePageMessage.ClosedField(),
				submitted: TablePageMessage.SubmittedField(),
				typedName: (value) => TablePageMessage.TypedName({ value }),
				pickedKind: (value) => TablePageMessage.PickedKind({ value }),
				pressedEnterOnKind: TablePageMessage.PressedEnterOnType(),
				typedChoices: (value) => TablePageMessage.TypedChoices({ value }),
			}),
		)
	}),
})
