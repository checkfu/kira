import { checkIn, namesIn, namesText, tooLargeForCell } from "@kira/board/CellText"
import { Command, Component, Mount, UiSchema } from "effect/ui"
import { browserClipboardLayer } from "./BrowserClipboard.ts"
import { writeClipboard } from "./Clipboard.ts"
import { readTsv, writeTsv } from "./Tsv.ts"
import { Html, HtmlCommand } from "effect/ui/html"
import { Menu, VirtualList, VirtualListScrollTo } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Equal, Schema, Stream } from "effect"
import * as Agent from "./agent/Agent.ts"
import { buttonStyle } from "./Button.ts"
import { Outcome } from "./domain/Outcome.ts"
import {
	FieldShortcut,
	isComputedKind,
	Item,
	Property,
	RecordViewEvents,
	Sort,
	Value,
	ViewInput,
	viewOf,
	visibleFields,
} from "./domain/Record.ts"
import type { View } from "./domain/Record.ts"
import { GlyphView } from "./Glyph.ts"
import { iconPaths } from "./icons/paths.ts"
import { Popover, PopoverTrigger } from "./Popover.ts"
import { slot } from "./Slot.ts"
import { EmptyState } from "./EmptyState.ts"
import { sx, liveRegion, visuallyHidden } from "./Sx.ts"
import "./Truncated.ts"
import { motionStyles } from "./Motion.ts"
import {
	UNTIL_CLOSED,
	COPY_WORDS,
	closeToast,
	onToastAction,
	showToast,
	ToastProvider,
} from "./Toast.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	icon,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	state,
} from "./tokens.stylex.ts"
import { collectionTouch, tableLead } from "./collection.stylex.ts"
import { gridEdge, gridVars } from "./grid.stylex.ts"
import { touchArea } from "./touch.stylex.ts"
import { RestoreCollectionFocus } from "./CollectionFocus.ts"
import { filterItems, isList, listOf } from "./domain/RecordQuery.ts"
import { searchMatches } from "./Menu.core.ts"
import { Peek } from "./Peek.ts"
import {
	calculate,
	calculationLabels,
	calculationOf,
	calculationsFor,
} from "./domain/Calculation.ts"
import { nestRecords } from "./domain/RecordTree.ts"
import {
	BusyMark,
	CellMarks,
	choicesOf,
	choiceValue,
	Edit,
	editorOf,
	fieldLocked,
	formatValue,
	groupItems,
	inputText,
	inputType,
	invalidValue,
	isEmpty,
	ItemAction,
	kindGlyph,
	kindWidth,
	optionOf,
	parseInput,
	picksMany,
	Pill,
	prunePending,
	readValue,
	refusals,
	sameValue,
	shownEdit,
	sortItems,
	TITLE,
	valueKind,
	ValueView,
} from "./Property.ts"
import type { Group } from "./Property.ts"
import {
	collectionIntent,
	recordName,
	RefusalToasts,
	NONE_IN_EDITOR,
	refusalToasts,
	shortcutTargets,
	someoneElses,
	untoasted,
	usableShortcuts,
} from "./RecordKeys.ts"
import { makeRequestNonce } from "./RequestNonce.ts"
import { direction, inlineKey } from "./Direction.ts"
import { only } from "./Emit.ts"
import { countLabel, labels, localeOf, localeSource, withLocale } from "./Locale.ts"
import { tableLabels } from "./locale/en/table.ts"
import { formatNumber } from "./domain/Format.ts"

const { t } = labels(tableLabels)

// Data Grid, the Data Grid: records as rows and fields as typed columns. A real <table> in the
// WAI-ARIA grid pattern: one Tab stop, arrows move between cells (the header row included), Enter
// or F2 edits, typing starts an edit, Delete clears, Escape cancels. Mod+C copies a cell, and
// pasting fills a block of cells from tab-separated text, one request per cell. Only the rows near
// the visible part are rendered.
//
// It takes `records`, `fields` and `view` as every record view does, and follows the view's sort,
// grouping, hidden fields, field order, filter and column widths. Clicking a header (Shift+click
// adds a second sort key), dragging a column's edge (or Alt+Left/Right on a header), and "Hide
// field" in a column's menu each ask for the next view with `RequestedView`; pass it back as `view`.
//
// The shared triage keys (RecordKeys.ts) work beside the arrows: j and k move down and up (Shift
// extends the selection), x selects the focused row, Space peeks at it (Space on a checkbox cell
// still toggles it, and Shift+Space selects), and each of `shortcuts` (s for Stage) opens that
// field's picker on the focused row, on the row's cell for that field (its title cell when the field
// is hidden). A pick applies to every selected row when the focused one is selected, one request per
// row. These keys don't start an edit by typing. Peek is a card over the grid's top end that follows
// focus and the pointer while the grid keeps its keys; Space again or Escape closes it. With
// `peek: "sheet"` it's a side sheet instead: j and k step through the rows in it and Escape closes it,
// putting focus back on the row's cell.
//
// Every field kind shows and edits in its cell: choices, people, ratings (a menu of star counts)
// and relations (a searchable menu of record titles, several at once) in a menu; text, numbers,
// dates, links, emails, phones and file URLs in an input; a checkbox toggles. Rollups and formulas
// are read-only and show #ERROR when the field or the cell failed. Numbers sit right-aligned in the
// field's format.
//
// The row number and the title stay put while the rest scrolls sideways. Cells say who filled them
// (an agent's ✦, a dot for anything else not typed here), shimmer while an agent fills them, show
// a dot when their inputs changed, and can carry a button ("Run agent", "Retry"). An edit is a
// request, as in List: the cell shows the new value at once, and a refusal puts the old one back,
// marks the cell, and posts a Toast through the nearest ToastProvider. Words typed that were
// refused go back in the cell's editor, marked, while the cell still holds what they replaced.

/** The rows a paste or its undo changed. A reply names the step it put back. */
export const GridRows = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	items: Schema.Array(Schema.String),
	from: Schema.optional(Schema.String),
	note: Schema.optional(Schema.String),
})

const GridPaste = /* @__PURE__ */ Schema.Struct({
	state: Schema.Literals(["ready", "sending", "retry"]),
	made: Schema.optional(GridRows),
})

export const gridPasteOf = (model: {
	readonly addingRows: boolean
	readonly retryRows: object | null
	readonly madeRows?: typeof GridRows.Type | undefined
}): typeof GridPaste.Type => ({
	state: model.addingRows ? "sending" : model.retryRows === null ? "ready" : "retry",
	made: model.madeRows,
})

export const DataGridProps = /* @__PURE__ */ Schema.Struct({
	/** the table's accessible name: "Tasks" */
	label: Schema.String,
	/** this table's id for agents, unique on the page; `table:<label>` by default */
	agentId: Schema.optional(Schema.String),
	/** the records to show, in the order the app gives them */
	records: Schema.Array(Item),
	/** every field, in its own order; the view hides and orders them */
	fields: Schema.Array(Property),
	/** how the records show: sort, groupBy, hidden, order, widths and filter */
	view: Schema.optional(ViewInput),
	/** the first, frozen column: the record's title. `editable` makes it a text cell */
	title: Schema.optional(
		Schema.Struct({
			label: Schema.String,
			width: Schema.optional(Schema.Finite),
			editable: Schema.optional(Schema.Boolean),
		}),
	),
	/** single keys that open a field's picker on the focused or selected rows: `{ key: "s", field: "stage" }` */
	shortcuts: Schema.optional(Schema.Array(FieldShortcut)),
	/** a checkbox per row and the action bar; true by default */
	selectable: Schema.optional(Schema.Boolean),
	/**
	 * actions offered on each record, such as archive or delete, in the selection's bar; one whose
	 * `key` is "Delete" also runs on the picked rows when Delete or Backspace is pressed in the grid
	 */
	actions: Schema.optional(Schema.Array(ItemAction)),
	/**
	 * an "add row" button with this label, emitting `RequestedCreate`; absent hides it (a synced
	 * table). The caller's `slots.actions` sit beside it, in one group under the rows
	 */
	create: Schema.optional(Schema.String),
	/** a record the app just added: its first cell takes focus as its row appears, ready to edit */
	focusRecord: Schema.optional(Schema.String),
	/**
	 * How many times the app has sent the reader to `focusRecord` (Enter in the name above the
	 * grid): each one puts focus on that row's first cell, though its row is already there.
	 */
	focusAsks: Schema.optional(Schema.Int),
	/** an ask for `focusRecord` opens its first cell ready to type, as a row just made is */
	focusEdit: Schema.optional(Schema.Boolean),
	/** Present when the grid can paste past the last row. */
	rowPaste: Schema.optional(GridPaste),
	/**
	 * what the rows picked belong to, such as which rows the page shows: when it changes, nothing
	 * is picked. Unset, the picking only ends by hand or when an action runs on it
	 */
	selectionScope: Schema.optional(Schema.String),
	/** each row gets an open button, and Enter on a read-only title opens it */
	openable: Schema.optional(Schema.Boolean),
	/**
	 * how Space shows a row: "card", a quick look over the grid's top end that follows focus and the
	 * pointer and leaves the grid its keys (the default), or "sheet", a side sheet with the whole record
	 */
	peek: Schema.optional(Schema.Literals(["card", "sheet"])),
	/** column edges can be dragged, or moved with Alt+Arrow keys on a header; each asks for a new view */
	resizable: Schema.optional(Schema.Boolean),
	/** a "+" header after the last column, emitting `RequestedAddColumn`: its label, "Add a column" */
	addColumn: Schema.optional(Schema.String),
	/** a menu on each header ("Edit field", "Delete field"), emitting `RequestedColumnAction` */
	columnActions: Schema.optional(Schema.Array(ItemAction)),
	/** a "Hide field" entry in each field's column menu, asking for a view with the field hidden */
	hideable: Schema.optional(Schema.Boolean),
	/** a "Freeze up to here" entry in each field's column menu, asking for a view with `frozen` set */
	freezable: Schema.optional(Schema.Boolean),
	/** field headers can be dragged to a new place, or moved with Alt+Shift+Arrow keys; each asks for a new view */
	movable: Schema.optional(Schema.Boolean),
	/** how many rows there are, where `records` are only those read so far: the foot says "200 of 260 rows" */
	total: Schema.optional(Schema.Int),
	/** why nothing here can be edited: "You can view this table, not edit it" */
	readOnly: Schema.optional(Schema.String),
	/**
	 * said as a toast when Escape throws away words typed in a cell, with an `undo` button; it or
	 * Mod+Z on that cell, before anything else is edited or the focus moves, opens its editor with
	 * them again. Left out, Escape drops them silently, as a spreadsheet does
	 */
	droppedNotice: Schema.optional(Schema.Struct({ title: Schema.String, undo: Schema.String })),
	/** show placeholder rows while the records load */
	loading: Schema.optional(Schema.Boolean),
	/** what the grid says when there are no records: a title and a hint */
	empty: Schema.optional(
		Schema.Struct({ title: Schema.String, hint: Schema.optional(Schema.String) }),
	),
	/** how each requested change settled: pending, accepted, or refused with a reason */
	outcomes: Schema.optional(Schema.Array(Outcome)),
	/** a sentence about the last bulk action or a table-level refusal */
	notice: Schema.optional(Schema.NullOr(Schema.String)),
	/** how tall rows are: `compact` (32px, the default) or `comfortable` (40px) */
	density: Schema.optional(Schema.Literals(["compact", "comfortable"])),
	/** a row's height in pixels, for a height neither density gives; wins over `density` */
	rowHeight: Schema.optional(Schema.Finite),
	/**
	 * a row under the records where each column adds up: a count, a sum, the earliest date. The
	 * person picks one per column; the pick comes back as `RequestedView`, in the view's `calculations`
	 */
	calculate: Schema.optional(Schema.Boolean),
	/**
	 * the app has put `records` in the order of the view's sort: the grid shows which columns they are
	 * sorted by, asks for another sort as it always does, and leaves the records as they come
	 */
	sorted: Schema.optional(Schema.Boolean),
	/** the locale numbers and dates are formatted in; the browser's by default */
	locale: Schema.optional(Schema.String),
})
export type DataGridProps = typeof DataGridProps.Type

const Focus = /* @__PURE__ */ Schema.Struct({ item: Schema.String, key: Schema.String })

/**
 * A cell with its editor open, and what the cell showed as it opened (`seen`): the change it ends
 * in is a change from that, whatever the list has been re-read to since. A shortcut's picker has
 * no `seen`: it is anchored on a cell, not editing it.
 */
const Opened = /* @__PURE__ */ Schema.Struct({
	item: Schema.String,
	key: Schema.String,
	seen: Schema.optional(Value),
	/**
	 * the row as it was as the editor opened: should the list lose it meanwhile (someone archived
	 * it), it stays drawn, marked archived, so its editor and the words in it are not thrown away
	 */
	row: Schema.optional(Item),
	/** the column's field as the editor opened, and its place: kept like the row, should it be taken away */
	field: Schema.optional(Schema.Struct({ at: Schema.Finite, property: Property })),
})

/** One cell's change, kept so Mod+Z can put it back. */
const Change = /* @__PURE__ */ Schema.Struct({
	item: Schema.String,
	key: Schema.String,
	before: Value,
	after: Value,
	/** A single new row, or the board's key for the paste or undo that changed this row. */
	made: Schema.optional(Schema.Union([Schema.Literal(true), Schema.String])),
	/** a paste that is making rows: the rows it made join this batch, so one Undo takes back all of the paste */
	pasted: Schema.optional(Schema.Boolean),
})
type Change = typeof Change.Type
const HISTORY = 50

/** Words Escape threw away from a cell's editor, which Mod+Z on that cell brings back; none by default. */
const Dropped = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("NothingDropped", {}),
	Schema.TaggedStruct("Dropped", { item: Schema.String, key: Schema.String, text: Schema.String }),
])
type Dropped = typeof Dropped.Type
const NOTHING_DROPPED: Dropped = { _tag: "NothingDropped" }

/** The toast that says a grid dropped words, one per grid, and the event its Undo sends. */
const droppedToastId = (nonce: string) => `dropped:${nonce}`
const droppedUndoEvent = (nonce: string) => `datagrid-dropped:${nonce}`

/** Dropped words outlive nothing: any edit, or a move off their cell, forgets them. */
const stillDropped = (model: Pick<DataGridModel, "dropped" | "focus" | "editing">): boolean =>
	model.dropped._tag === "Dropped" &&
	model.editing === null &&
	model.focus?.item === model.dropped.item &&
	model.focus.key === model.dropped.key

export const DataGridModel = /* @__PURE__ */ Schema.Struct({
	nonce: Schema.String,
	seq: Schema.Finite,
	focus: Schema.NullOr(Focus),
	selected: Schema.Array(Schema.String),
	anchor: Schema.NullOr(Schema.String),
	/** a row the app sent the reader to before its row was laid out: asked again once it is */
	wanted: Schema.NullOr(Schema.String),
	/**
	 * New row was pressed and its row is not here yet: what is typed meanwhile is held for the new
	 * row's name (`text`), and Enter pressed meanwhile saves it (`entered`), as they would in its editor
	 */
	making: Schema.NullOr(Schema.Struct({ text: Schema.String, entered: Schema.Boolean })),
	/** the cell being edited, or the cell a shortcut's picker is anchored on */
	editing: Schema.NullOr(Opened),
	/** a shortcut's picker: the field it changes and the rows it changes */
	shortcut: Schema.NullOr(
		Schema.Struct({ field: Schema.String, targets: Schema.Array(Schema.String) }),
	),
	draft: Schema.String,
	query: Schema.String,
	pending: Schema.Array(Edit),
	dismissed: Schema.Array(Schema.String),
	/** the refusals already posted as toasts */
	toasted: Schema.Array(Schema.String),
	scroll: Schema.NullOr(VirtualListScrollTo),
	/** a column edge being dragged: where it started, and its width now */
	resizing: Schema.NullOr(
		Schema.Struct({
			key: Schema.String,
			x: Schema.Finite,
			base: Schema.Finite,
			width: Schema.Finite,
		}),
	),
	/** the press began on the cell that already had focus, so its click edits */
	armed: Schema.Boolean,
	/** the column whose menu is open */
	columnMenu: Schema.NullOr(Schema.String),
	/** the column whose calculation menu is open */
	calcMenu: Schema.optional(Schema.NullOr(Schema.String)),
	/** the groups folded away, by value */
	collapsed: Schema.Array(Schema.String),
	/** the row shown in Peek */
	peek: Schema.NullOr(Schema.String),
	/** the corner a cell range started from; the range runs from it to the focused cell */
	range: Schema.NullOr(Focus),
	/** a pointer is down on a cell, so moving over others stretches the range */
	selecting: Schema.Boolean,
	/** the rows the open editor writes to besides its own: the range's, or the selected rows */
	targets: Schema.Array(Schema.String),
	/** the edits this grid asked for, newest last, each a batch Mod+Z puts back at once */
	history: Schema.Array(Schema.Array(Change)),
	/** The next undo waits for the board to say which rows it actually put back. */
	replaying: Schema.optional(Schema.Boolean),
	/** the batches Mod+Z put back, for Mod+Shift+Z */
	future: Schema.Array(Schema.Array(Change)),
	/** the column being dragged to a new place */
	dragging: Schema.NullOr(Schema.String),
	/** the column it is over and the side it would land on; null while it would move nowhere */
	landing: Schema.NullOr(Schema.Struct({ on: Schema.String, after: Schema.Boolean })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** what the last paste or fill couldn't do, said under the toolbar until the next change */
	said: Schema.String,
	/** the device's pointer is coarse (a finger), so rows default to a taller height */
	coarse: Schema.Boolean,
	/** words Escape threw away, while Mod+Z on their cell can bring them back (`droppedNotice`) */
	dropped: Dropped.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOTHING_DROPPED))),
})
export type DataGridModel = typeof DataGridModel.Type

export const DataGridMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	FocusedCell: { item: Schema.String, key: Schema.String },
	PressedCell: { item: Schema.String, key: Schema.String, shift: Schema.optional(Schema.Boolean) },
	ClickedCell: { item: Schema.String, key: Schema.String, shift: Schema.optional(Schema.Boolean) },
	EnteredCell: { item: Schema.String, key: Schema.String },
	ReleasedPointer: {},
	DoubleClickedCell: { item: Schema.String, key: Schema.String },
	PressedKey: {
		key: Schema.String,
		shift: Schema.Boolean,
		alt: Schema.Boolean,
		mod: Schema.Boolean,
	},
	ClickedSelect: { item: Schema.String, shift: Schema.Boolean },
	ClickedSelectAll: {},
	RequestedSelection: { items: Schema.Array(Schema.String) },
	ClickedClearSelection: {},
	ClickedAction: { action: Schema.String },
	ActivatedRow: { item: Schema.String },
	ClickedHeader: { key: Schema.String, shift: Schema.optional(Schema.Boolean) },
	ClickedSort: { key: Schema.String, direction: Schema.NullOr(Schema.Literals(["asc", "desc"])) },
	ClickedCellAction: { item: Schema.String, key: Schema.String, action: Schema.String },
	CommittedEdit: { item: Schema.String, key: Schema.String, value: Value },
	UpdatedDraft: { text: Schema.String },
	SubmittedDraft: {},
	PressedEditorKey: { key: Schema.String, shift: Schema.Boolean },
	BlurredEditor: {},
	/** a key pressed on New row while the row it asked for is not here yet */
	HeldKey: { key: Schema.String },
	/** focus left New row: nothing more is held for its row */
	LeftCreate: {},
	/** the editor was asked to take focus: it may not be drawn yet (its row is not) */
	CompletedEditorFocus: { found: Schema.Boolean, retry: Schema.Int },
	CompletedEditorWait: { retry: Schema.Int },
	RequestedCloseEditor: {},
	PickedEditorOption: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
	RequestedEditorQuery: { query: Schema.String },
	ClickedDismissRefusal: { request: Schema.String },
	ClickedCreate: { group: Schema.optional(Schema.String) },
	ToggledGroup: { group: Schema.String },
	PastedText: { text: Schema.String },
	PressedResize: { key: Schema.String, x: Schema.Finite },
	ClickedAddColumn: {},
	ToggledColumnMenu: { key: Schema.String, open: Schema.Boolean },
	ToggledCalcMenu: { key: Schema.String, open: Schema.Boolean },
	PickedCalculation: { key: Schema.String, calculation: Schema.NullOr(Schema.String) },
	ClickedColumnAction: { key: Schema.String, action: Schema.String },
	ClickedHideColumn: { key: Schema.String },
	ClickedFreezeColumn: { key: Schema.String },
	StartedColumnDrag: { key: Schema.String },
	EndedColumnDrag: {},
	DraggedColumnOver: { on: Schema.String, after: Schema.Boolean },
	LeftColumn: { on: Schema.String },
	DroppedColumn: { key: Schema.String, on: Schema.String, after: Schema.Boolean },
	ClickedUndo: {},
	PressedEditorUndo: {},
	/** Undo on the toast that said words were dropped */
	PressedDroppedUndo: {},
	ClickedRowNumber: { item: Schema.String },
	CompletedMeasurePointer: { coarse: Schema.Boolean },
	ClickedDismissNotice: {},
	ClickedRedo: {},
	MovedResize: { x: Schema.Finite },
	ReleasedResize: {},
	ClickedPeek: { item: Schema.String },
	/** the pointer came onto a row while the peek card is open: it shows that row */
	HoveredRow: { item: Schema.String },
	ClosedPeek: {},
	SteppedPeek: { by: Schema.Literals([1, -1]) },
	OpenedPeekRecord: {},
	RefusedEdits: { requests: Schema.Array(Schema.String) },
	CompletedFocus: {
		found: Schema.Boolean,
		item: Schema.String,
		key: Schema.String,
		retry: Schema.Finite,
	},
	/** the app sent the reader to a row: now, if it is there, else once it is */
	AskedFocus: { item: Schema.String },
	/** the app made rows from a paste: Undo takes them back */
	MadeRows: GridRows.fields,
	/** the rows changed: a row the app sent the reader to before it was there may be now */
	CheckedWanted: {},
	ChangedSort: {},
	CompletedWaitForPaint: { item: Schema.String, key: Schema.String, retry: Schema.Finite },
})
export type DataGridMessage = typeof DataGridMessage.Type

export const DataGridEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	...RecordViewEvents,
	/** a cell's button: "Run agent", "Retry", a button field's press */
	RequestedCellAction: { item: Schema.String, key: Schema.String, action: Schema.String },
	/** the menu of a `searched` field opened (an empty query), or what is typed in it changed */
	RequestedOptions: { key: Schema.String, query: Schema.String },
	/** the "+" header was pressed: open a field editor to add a field */
	RequestedAddColumn: {},
	/** one of `columnActions` on a column (title for the first) */
	RequestedColumnAction: { key: Schema.String, action: Schema.String },
	/** Undo took back a row added here, or Redo brought it back: `archived` says which */
	RequestedArchive: { items: Schema.Array(Schema.String), archived: Schema.Boolean },
	RequestedUndoRows: { from: Schema.String, items: Schema.Array(Schema.String) },
	/** lines were pasted past the last row: each is a new row, its cells by column (only with `rowPaste`) */
	RequestedRows: {
		rows: Schema.Array(Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.Unknown }))),
	},
})
export type DataGridEvents = typeof DataGridEvents.Type

const NONE = ":none"
/** what a dragged column header carries */
const COLUMN_DRAG = "application/x-uicontext-column"
/** the header row's id, for focus */
const HEADER = ":header"
/** the lead column's width: wider on a touch screen, where its checkbox and tools are finger-sized */
const leadOf = (props: { readonly openable?: boolean | undefined }) =>
	props.openable === true ? tableLead.openable : tableLead.width
const MIN_WIDTH = 72
const ADD_WIDTH = 44
const GROUP_HEIGHT = 36
const MAX_WIDTH = 800

// --- layout ----------------------------------------------------------------------------------------

interface Column {
	readonly key: string
	readonly property: Property
	readonly width: number
	/** where a frozen column sticks, as a CSS length; undefined when it scrolls */
	readonly left: string | undefined
}

type Entry =
	| { readonly _tag: "Group"; readonly group: Group; readonly collapsed: boolean }
	| { readonly _tag: "Row"; readonly item: Item }

/** With the view's `subItems`: a row's depth, how many rows sit right under it, and whether they're folded. */
interface Nesting {
	readonly depth: number
	readonly children: number
	readonly folded: boolean
}

interface Layout {
	readonly view: View
	/** what the body shows, in order: group headers and the rows of open groups */
	readonly entries: ReadonlyArray<Entry>
	/** an entry's index, by row id or group key */
	readonly at: ReadonlyMap<string, number>
	/** the rows the body shows, in order, for paste */
	readonly visible: ReadonlyArray<Item>
	readonly grouped: Property | undefined
	/** every row the view shows, in display order, folded ones included */
	readonly order: ReadonlyArray<Item>
	/** a row's number, counted within its group */
	readonly numbers: ReadonlyMap<string, number>
	readonly keys: ReadonlyArray<string>
	/** every record by id, the ones the filter leaves out included */
	readonly byId: ReadonlyMap<string, Item>
	readonly index: ReadonlyMap<string, number>
	/** the title first, then the columns */
	readonly columns: ReadonlyArray<Column>
	readonly cells: ReadonlyArray<string>
	/** a body row's index among `visible`, for cell ranges */
	readonly row: ReadonlyMap<string, number>
	/** the frozen fields after the title */
	readonly frozen: number
	/** how far the frozen columns reach, as a CSS length: what a focused cell must clear */
	readonly frozenEdge: string
	/** each shown row's place among sub-items, when the view nests them */
	readonly nested: ReadonlyMap<string, Nesting> | undefined
}

/** The title column's width: its own on a wide grid; on a phone, where it doesn't stay put, most of the grid. */
const titleWidth = (width: number) => `min(${width}px, max(45cqi, min(60cqi, 560px - 40cqi)))`

const rowKey = (id: string) => `r:${id}`
const groupKey = (value: string) => `g:${value}`
const isGroupKey = (key: string) => key.startsWith("g:")

const layouts = new WeakMap<
	ReadonlyArray<Item>,
	{ readonly key: string; readonly fields: ReadonlyArray<Property>; readonly layout: Layout }
>()

const titlePropertyOf = (props: DataGridProps): Property => ({
	key: TITLE,
	label: props.title?.label ?? "Name",
	kind: "text",
	empty: "Untitled",
})

const layoutOf = (props: DataGridProps, collapsed: ReadonlyArray<string>): Layout => {
	const view = viewOf(props.view, "table")
	const cacheKey = JSON.stringify([view, props.title, props.locale, props.fields.length, collapsed])
	const cached = layouts.get(props.records)
	if (cached !== undefined && cached.key === cacheKey && cached.fields === props.fields) {
		return cached.layout
	}
	const widths = view.widths ?? {}
	const title: Column = {
		key: TITLE,
		property: titlePropertyOf(props),
		width: widths[TITLE] ?? props.title?.width ?? 280,
		left: leadOf(props),
	}
	const shown = visibleFields(props.fields, view)
	const frozen = Math.max(0, Math.min(shown.length, Math.floor(view.frozen ?? 0)))
	let edge = 0
	const columns = [
		title,
		...shown.map((property, n) => {
			const width = widths[property.key] ?? kindWidth[property.kind]
			const left =
				n < frozen ? `calc(${leadOf(props)} + ${edge}px + ${titleWidth(title.width)})` : undefined
			if (n < frozen) {
				edge += width
			}
			return { key: property.key, property, width, left }
		}),
	]
	const filtered = filterItems(props.records, view.filter, props.fields)
	const sorted =
		props.sorted === true ? filtered : sortItems(filtered, props.fields, view.sort, props.locale)
	const grouped =
		view.groupBy === null ? undefined : props.fields.find((p) => p.key === view.groupBy)
	const entries: Array<Entry> = []
	const order: Array<Item> = []
	const numbers = new Map<string, number>()
	// with sub-items, rows sit under their parent; a folded parent's rows are left out
	const parent =
		view.subItems === undefined ? undefined : props.fields.find((p) => p.key === view.subItems)
	const folded = collapsed.flatMap((key) => (key.startsWith("r:") ? [key.slice(2)] : []))
	const nested = parent === undefined ? undefined : new Map<string, Nesting>()
	const rowsOf = (items: ReadonlyArray<Item>, closed: boolean) => {
		const open =
			parent === undefined
				? undefined
				: new Set(nestRecords(items, parent.key, folded).map((row) => row.item.id))
		const rows =
			parent === undefined
				? items.map((item) => ({ item, depth: 0, children: 0, folded: false }))
				: nestRecords(items, parent.key)
		rows.forEach((row, n) => {
			order.push(row.item)
			numbers.set(row.item.id, n + 1)
			nested?.set(row.item.id, {
				depth: row.depth,
				children: row.children,
				folded: folded.includes(row.item.id),
			})
			if (!closed && (open === undefined || open.has(row.item.id))) {
				entries.push({ _tag: "Row", item: row.item })
			}
		})
	}
	if (grouped === undefined) {
		rowsOf(sorted, false)
	} else {
		for (const group of groupItems(sorted, grouped, { locale: props.locale })) {
			const closed = collapsed.includes(group.value)
			entries.push({ _tag: "Group", group, collapsed: closed })
			rowsOf(group.items, closed)
		}
	}
	const layout: Layout = {
		view,
		entries,
		at: new Map(
			entries.map((e, n) => [e._tag === "Group" ? groupKey(e.group.value) : e.item.id, n]),
		),
		visible: entries.flatMap((e) => (e._tag === "Row" ? [e.item] : [])),
		grouped,
		order,
		numbers,
		keys: entries.map((e) => (e._tag === "Group" ? groupKey(e.group.value) : rowKey(e.item.id))),
		byId: new Map(props.records.map((i) => [i.id, i])),
		index: new Map(order.map((i, n) => [i.id, n])),
		columns,
		cells: columns.map((c) => c.key),
		row: new Map(
			entries.flatMap((e) => (e._tag === "Row" ? [e.item.id] : [])).map((id, n) => [id, n]),
		),
		frozen,
		frozenEdge: `calc(${leadOf(props)} + ${edge}px + ${titleWidth(title.width)})`,
		nested,
	}
	layouts.set(props.records, { key: cacheKey, fields: props.fields, layout })
	return layout
}

const effectiveFocus = (
	layout: Layout,
	focus: DataGridModel["focus"],
): NonNullable<DataGridModel["focus"]> => {
	if (focus !== null && (focus.item === HEADER || layout.at.has(focus.item))) {
		return layout.cells.includes(focus.key) ? focus : { item: focus.item, key: TITLE }
	}
	const first = layout.entries[0]
	return {
		item:
			first === undefined
				? HEADER
				: first._tag === "Group"
					? groupKey(first.group.value)
					: first.item.id,
		key: TITLE,
	}
}

/** Whether a column action shows in `key`'s column menu. */
const offersOn = (action: ItemAction, key: string): boolean =>
	action.columns === undefined || action.columns.includes(key)

const propertyOf = (props: DataGridProps, key: string): Property | undefined =>
	key === TITLE ? titlePropertyOf(props) : props.fields.find((p) => p.key === key)

/** The first few of the words left out, and how many more: ": a, b, c, and 2 more", or nothing if none were written. */
const named = (words: ReadonlyArray<string>): string => {
	const written = words.filter((word) => word.trim() !== "")
	const first = written
		.slice(0, 3)
		.map((word) => (word.length > 30 ? `${word.slice(0, 29)}…` : word))
	const more = written.length - first.length
	return first.length === 0 ? "" : `: ${first.join(", ")}${more > 0 ? `, and ${more} more` : ""}`
}

/** Said of a row that left the list while a cell of it was being typed in. */
export const ARCHIVED_UNDER_EDIT = "This row was archived by someone else, so nothing here saves."

/** Said of a column that was retired while a cell of it was being typed in. */
export const RETIRED_UNDER_EDIT = "This column was retired by someone else, so nothing here saves."

/** What someone else took away from under an open editor: why it saves nothing, and what it is in. */
type LeftBehind = { readonly why: string; readonly where: string }

/** What the grid says, while it is open, of such a cell, and after the words are sent to it. */
const staysSaid = (left: LeftBehind) => `${left.why} Your words are still here: copy them.`

/** The row an open editor belongs to, once the list no longer has it. */
const rowLeft = (editing: DataGridModel["editing"], props: DataGridProps): Item | undefined =>
	props.records.some((each) => each.id === editing?.row?.id) ? undefined : editing?.row

/** The field an open editor belongs to, once the grid no longer has it. */
const fieldLeft = (editing: DataGridModel["editing"], props: DataGridProps) =>
	props.fields.some((each) => each.key === editing?.field?.property.key)
		? undefined
		: editing?.field

/** Undefined while the cell of the open editor can still be saved, or no editor is open. */
const leftBehind = (
	model: Pick<DataGridModel, "editing">,
	props: DataGridProps,
): LeftBehind | undefined =>
	rowLeft(model.editing, props) !== undefined
		? { why: ARCHIVED_UNDER_EDIT, where: "in an archived row" }
		: fieldLeft(model.editing, props) !== undefined
			? { why: RETIRED_UNDER_EDIT, where: "in a retired column" }
			: model.editing !== null && props.readOnly !== undefined
				? { why: props.readOnly, where: "in a table that can't be changed now" }
				: undefined

/**
 * The props with the cell an editor is open on put back until the editor shuts: its row, at the
 * end, or its column, in its place, each as it was, locked and so drawn dim; and its column shown,
 * if the view hid it. Were the cell to go, the focus would fall on the row's name, and the rest of
 * what is typed would be saved over that.
 */
const withLeftBehind = (
	props: DataGridProps,
	model: Pick<DataGridModel, "editing">,
): DataGridProps => {
	const row = rowLeft(model.editing, props)
	const field = fieldLeft(model.editing, props)
	const key = model.editing?.field?.property.key
	const hidden = props.view?.hidden ?? []
	return row === undefined && field === undefined && (key === undefined || !hidden.includes(key))
		? props
		: {
				...props,
				records:
					row === undefined
						? props.records
						: [...props.records, { ...row, locked: ARCHIVED_UNDER_EDIT }],
				fields:
					field === undefined
						? props.fields
						: props.fields.toSpliced(field.at, 0, {
								...field.property,
								readOnly: RETIRED_UNDER_EDIT,
							}),
				view: { ...props.view, hidden: hidden.filter((each) => each !== key) },
			}
}

/** Why a cell can't be edited, or undefined when it can. */
const lockedReason = (props: DataGridProps, item: Item, key: string): string | undefined => {
	if (props.readOnly !== undefined) {
		return props.readOnly
	}
	if (key === TITLE) {
		return props.title?.editable === true
			? item.locked
			: "The title is edited on the record's page."
	}
	const property = propertyOf(props, key)
	if (property === undefined) {
		return `There's no field ${key}.`
	}
	return item.locked ?? fieldLocked(property) ?? item.cells?.[key]?.locked
}

const shownValue = (model: DataGridModel, props: DataGridProps, item: Item, key: string): Value => {
	const shown = shownEdit(model.pending, props.outcomes, item, key)
	return shown._tag === "Pending" ? shown.value : readValue(item, key)
}

const visibleSelection = (model: DataGridModel, layout: Layout) =>
	model.selected.filter((id) => layout.index.has(id))

/** The picked records an action runs on: those of its `items`, or all of them when it names none. */
const actionTargets = (action: ItemAction, picked: ReadonlyArray<string>) =>
	action.items === undefined ? picked : picked.filter((id) => action.items?.includes(id) === true)

const widthOf = (model: DataGridModel, column: Column) =>
	model.resizing?.key === column.key ? model.resizing.width : column.width

/** The shortcuts that open something here: a field that is editable and not computed. */
const liveShortcuts = (props: DataGridProps) =>
	props.readOnly !== undefined
		? []
		: usableShortcuts(props.shortcuts, props.fields).filter((s) => {
				const field = props.fields.find((f) => f.key === s.field)
				return field !== undefined && fieldLocked(field) === undefined
			})

/** The sort a header click asks for: a new first key, its direction flipped, then dropped; Shift adds or flips a later key. */
const nextSort = (sort: ReadonlyArray<Sort>, key: string, add: boolean): ReadonlyArray<Sort> => {
	const at = sort.findIndex((s) => s.key === key)
	const current = sort[at]
	if (!add) {
		if (at !== 0 || current === undefined) {
			return [{ key, direction: "asc" }]
		}
		return current.direction === "asc" ? [{ key, direction: "desc" }] : []
	}
	if (current === undefined) {
		return [...sort, { key, direction: "asc" }]
	}
	return current.direction === "asc"
		? sort.map((s) => (s.key === key ? { key, direction: "desc" as const } : s))
		: sort.filter((s) => s.key !== key)
}

/** A cell range: its rows in body order and its columns, or null when focus isn't on a body cell. */
interface Range {
	readonly rows: ReadonlyArray<Item>
	readonly keys: ReadonlyArray<string>
	/** one cell: no range to speak of */
	readonly single: boolean
}

const rangeOf = (model: DataGridModel, layout: Layout): Range | null => {
	const focus = model.focus
	if (focus === null) {
		return null
	}
	const at = layout.row.get(focus.item)
	const col = layout.cells.indexOf(focus.key)
	if (at === undefined || col < 0) {
		return null
	}
	const anchor = model.range
	const from = anchor === null ? undefined : layout.row.get(anchor.item)
	const fromCol = anchor === null ? -1 : layout.cells.indexOf(anchor.key)
	if (from === undefined || fromCol < 0) {
		const here = layout.visible[at]
		return here === undefined ? null : { rows: [here], keys: [focus.key], single: true }
	}
	const rows = layout.visible.slice(Math.min(at, from), Math.max(at, from) + 1)
	const keys = layout.cells.slice(Math.min(col, fromCol), Math.max(col, fromCol) + 1)
	return { rows, keys, single: rows.length === 1 && keys.length === 1 }
}

/** A value as copied text that pastes back as the same value: labels for choices, ISO dates, raw numbers. */
const copiedText = (property: Property, value: Value, locale: string | undefined): string => {
	if (value === null) {
		return ""
	}
	const label = (v: string) => property.options?.find((o) => o.value === v)?.label ?? v
	switch (property.kind) {
		case "select":
		case "person":
			return typeof value === "string" ? label(value) : ""
		case "multiSelect":
			return isList(value) ? namesText(value.map(label)) : ""
		case "relation":
			return isList(value) ? value.map(label).join(", ") : ""
		case "attachment":
			return Array.isArray(value) ? value.join(" ") : ""
		case "checkbox":
			return value === true ? "true" : "false"
		case "rollup":
		case "formula":
			return formatValue(property, value, locale)
		default:
			return Array.isArray(value) ? value.join(", ") : String(value)
	}
}

/** Reads pasted text as a value of the property's kind, choices by label or value. */
const pastedValue = (property: Property, text: string): Value => {
	const trimmed = text.trim()
	if (trimmed === "") {
		return property.kind === "attachment" ? [] : null
	}
	const known = (t: string) =>
		property.options?.find((o) => o.value === t || o.label.toLowerCase() === t.toLowerCase())?.value
	const choice = (t: string) => known(t) ?? t
	switch (property.kind) {
		case "select":
		case "person":
			return choice(trimmed)
		case "multiSelect":
			return namesIn(trimmed, (name) => known(name) !== undefined).map(choice)
		case "relation":
			// one record alone: a comma is part of its title
			if (property.relation?.multiple === false) {
				return [choice(trimmed)]
			}
			return trimmed
				.split(",")
				.map((t) => t.trim())
				.filter((t) => t !== "")
				.map(choice)
		case "rating": {
			const stars = Array.from(trimmed).filter((c) => c === "★").length
			return stars > 0 ? stars : parseInput(property, text)
		}
		case "checkbox":
			return checkIn(trimmed) ?? text
		default:
			return parseInput(property, text)
	}
}

/** What a field takes, for a paste it couldn't: "Estimate takes a number." */
const takesText = (property: Property, value: Value): string => {
	if (property.kind === "number" && typeof value === "string" && tooLargeForCell(value)) {
		return `${property.label} is too large. Use a text column to keep every digit.`
	}
	const takes: Partial<Record<Property["kind"], string>> = {
		number: "a number",
		date: "a date, like 2026-12-04",
		select: "one of its choices",
		person: "one of its people",
		multiSelect: "its choices, separated by commas",
		relation: "records it can link, by title",
		rating: `a whole number from 0 to ${property.max ?? 5}`,
		checkbox: "true or false",
		email: "an email address",
		url: "a link",
		attachment: "file links",
	}
	return `${property.label} takes ${takes[property.kind] ?? "a different value"}.`
}

/** Whether the device's pointer is a finger, measured once on the client. */
/** Focuses a just-added record's first cell as its row appears. */
const FocusAdded = /* @__PURE__ */ Mount.make(
	"DataGrid.FocusAdded",
	{ args: { want: Schema.Boolean } },
	(node: HTMLElement, { want }) =>
		Effect.sync(() => {
			if (want) {
				node.focus()
			}
			return Component.noop
		}),
)

const MeasurePointer = /* @__PURE__ */ Mount.make(
	"DataGrid.MeasurePointer",
	{},
	(node: HTMLElement) =>
		Effect.sync(
			() => node.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches === true,
		),
)

/** The footer's word on a range: its size, and the sum and average of its numbers. */
const rangeSummary = (range: Range, props: DataGridProps, model: DataGridModel): string => {
	const format = new Intl.NumberFormat(props.locale, { maximumFractionDigits: 2 })
	const numbers = range.rows.flatMap((row) =>
		range.keys.flatMap((key) => {
			const property = propertyOf(props, key)
			const value = shownValue(model, props, row, key)
			return property !== undefined && numeric(property) && typeof value === "number" ? [value] : []
		}),
	)
	const size = `${format.format(range.rows.length * range.keys.length)} cells`
	if (numbers.length === 0) {
		return `· ${size}`
	}
	const sum = numbers.reduce((a, b) => a + b, 0)
	return `· ${size} · Sum ${format.format(sum)} · Average ${format.format(sum / numbers.length)}`
}

/** Whether a field's values read as numbers, so its cells sit right-aligned. */
const numeric = (property: Property) => valueKind(property) === "number"

// --- commands and mounts ----------------------------------------------------------------------------

const Cell = /* @__PURE__ */ Html.ref("DataGrid.cell", "td")
const Header = /* @__PURE__ */ Html.ref("DataGrid.header", "th")
const Editor = /* @__PURE__ */ Html.ref("DataGrid.editor", "input")
/** What asking for a row also changes: nothing is held for its name now, and the grid brings it into view. */
type Reached = {
	readonly making?: null
	readonly scroll?: { target: { _tag: "Key"; key: string }; align: "nearest"; id: number }
	readonly seq?: number
}
const CreateButton = /* @__PURE__ */ Html.ref("DataGrid.create", "button")

/** Asks the editor for focus; a row that is not drawn yet has none, so it is asked again as the page paints. */
const focusEditor = (retry = 0) =>
	HtmlCommand.focus(Editor, ({ found }) => DataGridMessage.CompletedEditorFocus({ found, retry }))
const cellRef = (item: string, key: string) => Cell.at(`${item}\u0001${key}`)

const focusCell = (item: string, key: string, retry = 0) =>
	isGroupKey(item)
		? HtmlCommand.focus(cellRef(item, ""), ({ found }) =>
				DataGridMessage.CompletedFocus({ found, item, key, retry }),
			)
		: item === HEADER
			? HtmlCommand.focus(Header.at(key), () => Component.noop)
			: HtmlCommand.focus(cellRef(item, key), ({ found }) =>
					DataGridMessage.CompletedFocus({ found, item, key, retry }),
				)

const silent = () => Component.noop

const CopyText = /* @__PURE__ */ Command.make(
	"DataGrid.CopyText",
	{ args: { text: Schema.String } },
	({ text }) => writeClipboard(text).pipe(Effect.ignore, Effect.as(Component.noop)),
)

/**
 * A browser drops an element's scroll offset when the element leaves the document, so a grid whose
 * element moves to a new parent (a panel docking beside it) would come back scrolled to the top
 * while its rows are still drawn where the user had scrolled: an empty grid. The viewport runs a
 * no-op animation, which starts again each time the element is inserted, and this puts the offset
 * back, which also tells the list to draw the rows there.
 */
const KeepScrollOnMove = /* @__PURE__ */ Mount.makeStream(
	"DataGrid.KeepScrollOnMove",
	{},
	(viewport: HTMLElement) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let top = viewport.scrollTop
					let left = viewport.scrollLeft
					const listeners = new AbortController()
					viewport.addEventListener(
						"scroll",
						() => {
							top = viewport.scrollTop
							left = viewport.scrollLeft
						},
						{ signal: listeners.signal, passive: true },
					)
					viewport.addEventListener(
						"animationstart",
						(event) => {
							// the edge fade's scroll-driven animation starts too; only the insertion one counts
							if (event.target !== viewport || event.animationName !== inserted) {
								return
							}
							if (viewport.scrollTop === top && viewport.scrollLeft === left) {
								return
							}
							viewport.scrollTo({ top, left, behavior: "instant" })
						},
						{ signal: listeners.signal },
					)
					return () => listeners.abort()
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/** Starts again whenever the viewport is inserted into the document; see KeepScrollOnMove. */
const inserted = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 1 } })
// the grid's end fades while there are more columns past it, and stops fading once scrolled there
const edgeFade = stylex.keyframes({
	from: { maskPosition: "-32px 0" },
	to: { maskPosition: "0 0" },
})

const RevealAddColumn = /* @__PURE__ */ Mount.make(
	"DataGrid.RevealAddColumn",
	{ args: { columns: Schema.Finite } },
	(button: HTMLElement, _args, changes) => {
		const view = button.ownerDocument.defaultView
		const viewport = button.closest("table")?.parentElement ?? null
		if (view === null || viewport === null) {
			return Effect.succeed(Component.noop)
		}
		// The dialog can restore focus in a different commit from the column update.
		return Stream.merge(changes, Stream.fromEventListener(button, "focus")).pipe(
			Stream.runForEach(() =>
				Effect.callback<void>((resume) => {
					const frame = view.requestAnimationFrame(() => {
						if (button.ownerDocument.activeElement === button) {
							const left = viewport.getBoundingClientRect().left + viewport.clientLeft
							const bounds = button.getBoundingClientRect()
							const right = left + viewport.clientWidth
							const offset =
								bounds.right > right ? bounds.right - right : Math.min(0, bounds.left - left)
							if (offset !== 0) {
								viewport.scrollBy({ left: offset, behavior: "instant" })
							}
						}
						resume(Effect.void)
					})
					return Effect.sync(() => view.cancelAnimationFrame(frame))
				}),
			),
			Effect.as(Component.noop),
		)
	},
)

// --- the agent contract ----------------------------------------------------------------------------

const SNAPSHOT_ROWS = 12

const DataGridAgent = Agent.contract({
	component: "DataGrid",
	message: DataGridMessage,
	id: (props: DataGridProps) => props.agentId ?? `table:${props.label}`,
	label: (_model: DataGridModel, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			/** the rows the view shows, after its filter */
			records: Schema.Finite,
			columns: Schema.Array(
				Schema.Struct({
					key: Schema.String,
					label: Schema.String,
					kind: Schema.String,
					readOnly: Schema.NullOr(Schema.String),
				}),
			),
			sort: Schema.Array(Sort),
			groupBy: Schema.NullOr(Schema.String),
			hidden: Schema.Array(Schema.String),
			shown: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					values: Schema.Record(Schema.String, Schema.String),
				}),
			),
			more: Schema.Finite,
			selected: Schema.Array(Schema.String),
			peek: Schema.NullOr(Schema.String),
			generating: Schema.Finite,
			refused: Schema.Array(
				Schema.Struct({ item: Schema.String, key: Schema.String, message: Schema.String }),
			),
			notice: Schema.NullOr(Schema.String),
			readOnly: Schema.NullOr(Schema.String),
		}),
		from: (model, props) => {
			const layout = layoutOf(props, model.collapsed)
			const columns = layout.columns.slice(1)
			return {
				records: layout.order.length,
				columns: columns.map((c) => ({
					key: c.key,
					label: c.property.label,
					kind: c.property.kind,
					readOnly: fieldLocked(c.property) ?? null,
				})),
				sort: layout.view.sort,
				groupBy: layout.view.groupBy,
				hidden: layout.view.hidden,
				shown: layout.order.slice(0, SNAPSHOT_ROWS).map((item) => ({
					id: item.id,
					title: recordName(item),
					values: Object.fromEntries(
						columns.map((c) => {
							const state = item.cells?.[c.key]
							const text = formatValue(
								c.property,
								shownValue(model, props, item, c.key),
								props.locale,
							)
							const mark =
								state?.status === "generating"
									? " (being filled)"
									: state?.status === "error"
										? ` (failed: ${state.note ?? "error"})`
										: state?.setBy?.agent === true
											? ` (filled by ${state.setBy.label})`
											: ""
							return [c.key, `${text}${mark}`]
						}),
					),
				})),
				more: Math.max(0, layout.order.length - SNAPSHOT_ROWS),
				selected: visibleSelection(model, layout).slice(0, 50),
				peek: model.peek,
				generating: props.records.reduce(
					(n, i) =>
						n + Object.values(i.cells ?? {}).filter((c) => c.status === "generating").length,
					0,
				),
				refused: refusals(model.pending, props.outcomes).map(({ item, key, message }) => ({
					item,
					key,
					message,
				})),
				notice: props.notice ?? null,
				readOnly: props.readOnly ?? null,
			}
		},
	},
	choices: (_model, props) => props.records.map((i) => ({ value: i.id, label: recordName(i) })),
	actions: {
		CommittedEdit: {
			description:
				"Set one cell. key: a column key (or title when it's editable). value: an option value, a list of them, text, a number, an ISO date, true/false, or null to clear",
			enabled: (_model, props) => props.readOnly === undefined,
			check: (
				_model,
				props,
				message: { readonly item: string; readonly key: string; readonly value: Value },
			) => {
				const item = props.records.find((i) => i.id === message.item)
				if (item === undefined) {
					return `There's no row ${message.item}.`
				}
				const locked = lockedReason(props, item, message.key)
				if (locked !== undefined) {
					return locked
				}
				const property = propertyOf(props, message.key)
				return property === undefined
					? `There's no field ${message.key}.`
					: invalidValue(property, message.value)
			},
			settled: (model, props, message: { readonly item: string; readonly key: string }) =>
				shownEdit(
					model.pending,
					props.outcomes,
					props.records.find((i) => i.id === message.item),
					message.key,
				)._tag !== "Pending",
		},
		ClickedCellAction: {
			description:
				"Press a cell's button, such as Run agent or Retry (see the cell's action in the page)",
			check: (
				_model,
				props,
				message: { readonly item: string; readonly key: string; readonly action: string },
			) =>
				props.records.find((i) => i.id === message.item)?.cells?.[message.key]?.action?.id ===
				message.action
					? undefined
					: `That cell has no ${message.action} button.`,
		},
		RequestedSelection: {
			description: "Select rows by id, replacing the selection ([] clears it)",
			enabled: (_model, props) => props.selectable !== false,
			check: (_model, props, message: { readonly items: ReadonlyArray<string> }) => {
				const missing = message.items.filter((id) => !props.records.some((i) => i.id === id))
				return missing.length === 0 ? undefined : `No rows ${missing.join(", ")}.`
			},
		},
		ClickedAction: {
			description:
				"Run one of the table's actions on the selected rows; destructive ones name the selection as the target",
			enabled: (model, props) => model.selected.length > 0 && (props.actions ?? []).length > 0,
			check: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).some((a) => a.id === message.action)
					? undefined
					: `${message.action} isn't one of this table's actions.`,
			// one message for every action: destructive ones are consequential, and target the selection
			consequential: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).find((a) => a.id === message.action)?.consequential === true,
			confirmationTitle: (_model, props, message: { readonly action: string }) =>
				props.actions?.find((action) => action.id === message.action)?.label,
			targetOf: (model, props) => ({
				selected: visibleSelection(model, layoutOf(props, model.collapsed)),
			}),
		},
		ClickedSort: {
			description:
				"Order the rows by a column key (or title), asc or desc, replacing the view's sort; direction null drops it",
			check: (_model, props, message: { readonly key: string }) =>
				propertyOf(props, message.key) === undefined
					? `There's no column ${message.key}.`
					: undefined,
		},
		ActivatedRow: {
			description: "Open a row",
			enabled: (_model, props) => props.openable === true,
			check: (_model, props, message: { readonly item: string }) =>
				props.records.some((i) => i.id === message.item)
					? undefined
					: `There's no row ${message.item}.`,
		},
		ClickedCreate: {
			description: "Add a row",
			enabled: (_model, props) => props.create !== undefined && props.readOnly === undefined,
		},
		ClickedAddColumn: {
			description: "Start adding a column",
			enabled: (_model, props) => props.addColumn !== undefined && props.readOnly === undefined,
		},
		ClickedColumnAction: {
			description:
				"Run one of a column's actions (key: a column key, or title); destructive ones name the column",
			enabled: (_model, props) => (props.columnActions ?? []).length > 0,
			check: (_model, props, message: { readonly key: string; readonly action: string }) =>
				propertyOf(props, message.key) === undefined
					? `There's no column ${message.key}.`
					: (props.columnActions ?? []).some(
								(a) => a.id === message.action && offersOn(a, message.key),
						  )
						? undefined
						: `${message.action} isn't one of the columns' actions.`,
			consequential: (_model, props, message: { readonly action: string }) =>
				(props.columnActions ?? []).some(
					(a) => a.id === message.action && a.consequential === true,
				),
			confirmationTitle: (_model, props, message: { readonly action: string }) =>
				props.columnActions?.find((action) => action.id === message.action)?.label,
			targetOf: (_model, _props, message: { readonly key: string }) => ({ column: message.key }),
		},
		ClickedHideColumn: {
			description: "Hide a field's column from this view (key: a field key)",
			enabled: (_model, props) => props.hideable === true,
			check: (_model, props, message: { readonly key: string }) =>
				props.fields.some((f) => f.key === message.key)
					? undefined
					: `There's no field ${message.key}.`,
		},
		ClickedPeek: {
			description: "Show a row's fields in Peek, beside the grid",
			check: (_model, props, message: { readonly item: string }) =>
				props.records.some((i) => i.id === message.item)
					? undefined
					: `There's no row ${message.item}.`,
		},
		ClosedPeek: {
			description: "Close Peek",
			enabled: (model) => model.peek !== null,
		},
	},
})

// --- styles ----------------------------------------------------------------------------------------------

const styles = stylex.create({
	// the selection's actions float over the rows' foot, so choosing a row never pushes the rows down
	// and the next tap lands where the person aimed
	floatingBar: {
		position: "absolute",
		insetInline: 0,
		bottom: space.lg,
		zIndex: 4,
		boxSizing: "border-box",
		width: "max-content",
		maxWidth: `calc(100% - ${space.xl} - ${space.xl})`,
		marginInline: "auto",
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: `calc(${density.header} - 12px)`,
		paddingInline: space.md,
		paddingBlock: space.xs,
		borderRadius: corner.popover,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		fontSize: font.sm,
		color: color.muted,
		opacity: { default: 1, "@starting-style": 0 },
		translate: {
			default: "0 0",
			"@starting-style": { default: "0 8px", "@media (prefers-reduced-motion: reduce)": "0 0" },
		},
		transitionProperty: "opacity, translate",
		transitionDuration: motion.enter,
		transitionTimingFunction: motion.easeOut,
	},
	root: {
		display: "flex",
		flexDirection: "column",
		height: "100%",
		minHeight: 0,
		position: "relative",
		containerType: "inline-size",
		color: color.fg,
		fontSize: font.base,
		backgroundColor: color.panel,
	},
	bar: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: 36,
		paddingInline: space.lg,
		paddingBlock: space.xs,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	barCount: {
		fontWeight: weight.medium,
		color: color.fg,
		marginInlineEnd: space.sm,
		fontVariantNumeric: "tabular-nums",
	},
	notice: { color: color.danger, fontSize: font.sm },
	refusal: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.sm,
		paddingBlock: space.xxs,
		borderRadius: corner.pill,
		backgroundColor: tint.dangerSoft,
		color: color.danger,
		fontSize: font.sm,
	},
	dismiss: {
		borderWidth: 0,
		padding: 0,
		backgroundColor: "transparent",
		color: "inherit",
		cursor: "pointer",
		fontSize: font.sm,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	viewport: {
		position: "relative",
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
		overscrollBehavior: "contain",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		// a fade 32px wide sits just past the right edge, so nothing fades until the grid scrolls
		// sideways; the scroll timeline slides it in while columns remain to the right
		maskImage: "linear-gradient(to right, black calc(100% - 32px), transparent)",
		maskSize: "calc(100% + 32px) 100%",
		maskRepeat: "no-repeat",
		maskPosition: "0 0",
		animationName: `${inserted}, ${edgeFade}`,
		animationDuration: "1ms, auto",
		animationTimingFunction: "linear",
		animationFillMode: "both",
		animationTimeline: "auto, scroll(self inline)",
	},
	table: {
		tableLayout: "fixed",
		borderCollapse: "separate",
		borderSpacing: 0,
		fontVariantNumeric: "tabular-nums",
	},
	width: (pixels: string) => ({ width: pixels }),
	th: {
		position: "sticky",
		top: 0,
		zIndex: 2,
		boxSizing: "border-box",
		// its bottom border sits outside the 44px a finger gets
		height: { default: 32, "@media (pointer: coarse)": `calc(${density.control} + 1px)` },
		paddingInline: space.md,
		textAlign: "start",
		fontWeight: weight.medium,
		fontSize: font.sm,
		color: stylex.firstThatWorks(gridVars.headerText, color.muted),
		whiteSpace: "nowrap",
		overflow: "hidden",
		backgroundColor: stylex.firstThatWorks(gridVars.headerBackground, color.panel),
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: stylex.firstThatWorks(gridVars.line, color.line),
		borderInlineEndWidth: stroke.hairline,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: stylex.firstThatWorks(gridVars.line, color.line),
		userSelect: "none",
		cursor: "default",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	thInner: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	thLabel: { flexGrow: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	thLabelEnd: { textAlign: "end" },
	headError: {
		flexShrink: 0,
		display: "inline-grid",
		placeItems: "center",
		width: 14,
		height: 14,
		borderRadius: corner.pill,
		backgroundColor: color.danger,
		color: color.panel,
		fontSize: font.xxs,
		fontWeight: weight.bold,
	},
	kind: { flexShrink: 0, width: 14, color: color.faint, fontSize: font.xs, textAlign: "center" },
	sortMark: { flexShrink: 0, color: color.fg, fontSize: font.xs },
	locked: { flexShrink: 0, color: color.faint, fontSize: font.xs },
	/**
	 * The row numbers and the title stick on a wide grid. On a phone they scroll with the rest, as a
	 * frozen field does: together they are wider than the screen holds beside them, and nothing else
	 * would show. Still sticky, so the header row keeps to the top
	 */
	frozenLead: {
		position: "sticky",
		insetInlineStart: { default: 0, "@container (max-width: 559px)": "auto" },
		zIndex: 1,
	},
	// the grid's root is its container: 100cqi is the width in view, whatever the columns add up to
	emptyInView: { position: "sticky", insetInlineStart: 0, width: "100cqi", maxWidth: "100%" },
	/** a frozen field: it sticks on a wide grid and scrolls with the rest on a phone */
	frozenField: {
		position: { default: "sticky", "@container (max-width: 559px)": "static" },
		zIndex: 1,
	},
	stickAt: (start: string) => ({ insetInlineStart: start }),
	// fixed shape: a scroll edge, not a lift
	/** the last frozen column's edge, so the scrolling ones pass under a line */
	frozenEdge: {
		boxShadow: {
			default: `1px 0 0 ${color.lineStrong}, 6px 0 8px -6px ${tint.fgStrong}`,
			"@container (max-width: 559px)": "none",
		},
	},
	thDragging: { opacity: state.dragged },
	/** where a dragged header would land: a line on that side, inside, as a header clips what is past it */
	thLandsBefore: { boxShadow: `inset 2px 0 0 ${color.accent}` },
	thLandsAfter: { boxShadow: `inset -2px 0 0 ${color.accent}` },
	tdInRange: { backgroundColor: `color-mix(in srgb, ${color.info} 14%, ${color.panel})` },
	stretching: { userSelect: "none" },
	/** keeps a focused cell clear of the sticky header and frozen columns as it scrolls into view */
	scrollPad: (edge: string) => ({
		scrollPaddingInlineStart: edge,
		scrollPaddingBlockStart: { default: 32, "@media (pointer: coarse)": density.control },
	}),
	footerTools: { display: "flex", gap: space.xs, marginInlineStart: "auto" },
	footerButton: {
		// a finger gets the control's whole size
		height: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		minWidth: { default: null, "@media (pointer: coarse)": density.control },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: { default: color.muted, ":disabled": color.faint },
		fontFamily: "inherit",
		fontSize: font.xs,
		cursor: { default: "pointer", ":disabled": "default" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	frozenTitle: {
		position: "sticky",
		insetInlineStart: { default: tableLead.width, "@container (max-width: 559px)": "auto" },
		zIndex: 1,
		[gridEdge.line]: stylex.firstThatWorks(gridVars.line, color.line),
		// fixed shape: a line and a soft shadow, so what scrolls beneath reads as beneath
		boxShadow: {
			default: `1px 0 0 ${gridEdge.line}, 6px 0 8px -6px ${tint.fgStrong}`,
			"@container (max-width: 559px)": "none",
		},
	},
	frozenTitleOpenable: {
		insetInlineStart: { default: tableLead.openable, "@container (max-width: 559px)": "auto" },
	},
	thFrozen: { zIndex: 3 },
	resizer: {
		position: "absolute",
		top: 0,
		bottom: 0,
		insetInlineEnd: -3,
		width: 6,
		zIndex: 1,
		cursor: "col-resize",
		touchAction: "none",
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.lineStrong },
		},
	},
	calcCell: {
		position: "sticky",
		bottom: 0,
		zIndex: 2,
		boxSizing: "border-box",
		height: 32,
		maxWidth: 0,
		paddingInline: space.xs,
		whiteSpace: "nowrap",
		overflow: "hidden",
		backgroundColor: stylex.firstThatWorks(gridVars.headerBackground, color.panel),
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: stylex.firstThatWorks(gridVars.line, color.line),
	},
	calcFrozen: { zIndex: 3 },
	calcButton: {
		display: "flex",
		justifyContent: "flex-end",
		width: "100%",
		height: `calc(${density.control} - 6px)`,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		alignItems: "center",
		overflow: "hidden",
		textOverflow: "ellipsis",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	// "Calculate" shows only when the pointer is over the row, or the button has focus; a touch screen always shows it
	calcEmpty: {
		opacity: {
			default: 1,
			"@media (hover: hover) and (pointer: fine)": 0,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": 1 },
			":focus-visible": 1,
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
	},
	headerMenu: {
		flexShrink: 0,
		// a touch screen has no hover to show it, so there it's an unseen 28px target with 44px around it
		width: { default: 20, "@media (pointer: coarse)": 28 },
		height: 20,
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.selected },
		},
		color: color.faint,
		fontSize: font.xs,
		cursor: "pointer",
		opacity: {
			default: 0,
			":focus-visible": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":focus-within")]: 1,
		},
	},
	menuAction: {
		display: "flex",
		alignItems: "center",
		width: "100%",
		height: density.control,
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
			":focus-visible": color.hover,
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	menuDanger: { color: color.danger },
	addColumn: { padding: 0, textAlign: "center" },
	addColumnButton: {
		width: "100%",
		height: "100%",
		padding: 0,
		borderWidth: 0,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: {
			default: color.faint,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontSize: font.lg,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	groupRow: {},
	groupCell: {
		boxSizing: "border-box",
		height: 36,
		padding: 0,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: stylex.firstThatWorks(gridVars.line, color.line),
		cursor: "default",
		outline: { default: "none", ":focus": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	groupInner: {
		position: "sticky",
		insetInlineStart: 0,
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		height: "100%",
		paddingInline: space.lg,
		fontSize: font.sm,
		fontWeight: weight.medium,
	},
	chevron: { width: 12, color: color.faint, fontSize: font.xs },
	chevronGlyph: { "::before": { content: "'▾'" } },
	chevronClosed: { rotate: { default: "-90deg", ":dir(rtl)": "90deg" } },
	groupCount: {
		color: color.faint,
		fontWeight: weight.regular,
		fontVariantNumeric: "tabular-nums",
	},
	groupAdd: {
		width: `calc(${density.control} - 8px)`,
		height: `calc(${density.control} - 8px)`,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.selected },
		},
		color: color.muted,
		fontSize: font.base,
		cursor: "pointer",
	},
	resizerActive: { backgroundColor: color.focusRing },
	row: {
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	rowHeight: (height: string) => ({ height }),
	// The default height on a touch screen from the first paint. The server can't know the pointer, and
	// the list sizes each row from MeasurePointer's answer, so a cell taller than the row stretches it
	// before that answer comes and the rows don't grow under the reader.
	tdCoarse: { height: { default: 32, "@media (pointer: coarse)": density.control } },
	// a row a finger can hit, whatever height the table asks for
	tdTouch: { height: { default: null, "@media (pointer: coarse)": density.control } },
	rowSelected: { backgroundColor: color.selected },
	rowPeeked: { boxShadow: `inset 2px 0 0 ${color.accent}` },
	rowTools: { display: "flex", alignItems: "center", gap: space.xxs },
	peekGlyph: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 1.4 / 1.5)`,
		strokeLinejoin: "round",
	},
	failed: {
		color: color.danger,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		letterSpacing: tracking.label,
	},
	td: {
		boxSizing: "border-box",
		height: 32,
		maxWidth: 0,
		paddingInline: space.md,
		paddingBlock: 0,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		backgroundColor: "inherit",
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: stylex.firstThatWorks(gridVars.line, color.line),
		borderInlineEndWidth: stroke.hairline,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: stylex.firstThatWorks(gridVars.line, color.line),
		cursor: "default",
		outline: { default: "none", ":focus": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	tdEditing: { paddingInline: 0, outline: { default: "none", ":focus": "2px solid transparent" } },
	tdPending: { color: color.muted },
	tdRefused: { boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.danger}` },
	tdChanged: {
		animationName: {
			default: stylex.keyframes({
				from: { backgroundColor: tint.infoSoft },
				to: { backgroundColor: "transparent" },
			}),
			"@media (prefers-reduced-motion: reduce)": "none",
		},
		animationDuration: "1.6s",
		animationTimingFunction: motion.easeOut,
	},
	tdLocked: { color: color.muted },
	/** the focused cell, which its lock reason sits under */
	anchor: (name: string) => ({ anchorName: name }),
	// why a cell can't be edited: the cell's description, and a tip under it while it has focus
	lockTip: {
		display: { default: "none", [stylex.when.ancestor(":focus")]: "block" },
		position: "fixed",
		inset: "auto",
		top: "anchor(bottom)",
		insetInlineStart: "anchor(self-start)",
		marginTop: space.xs,
		positionTryFallbacks: "flip-block",
		zIndex: 3,
		boxSizing: "border-box",
		maxWidth: "min(280px, calc(100vw - 16px))",
		paddingBlock: space.xs,
		paddingInline: space.md,
		borderRadius: `calc(${corner.popover} - 4px)`,
		backgroundColor: color.fg,
		color: color.app,
		boxShadow: elevation.raised,
		fontSize: font.xs,
		fontWeight: weight.medium,
		lineHeight: leading.label,
		whiteSpace: "normal",
		pointerEvents: "none",
	},
	lockTipAnchor: (name: string) => ({ positionAnchor: name }),
	// why the words in an open editor are not saved: a tip under it for as long as it is open
	editTip: { display: "block", backgroundColor: color.danger },
	cellInner: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0, height: "100%" },
	cellValue: {
		flexGrow: 1,
		minWidth: 0,
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		overflow: "hidden",
	},
	numberCell: { justifyContent: "flex-end" },
	inputNumber: { textAlign: "end", fontVariantNumeric: "tabular-nums" },
	lead: {
		boxSizing: "border-box",
		width: tableLead.width,
		// on a touch screen the checkbox and each tool fill a 44px column of their own
		paddingInline: { default: space.sm, "@media (pointer: coarse)": 0 },
		color: color.faint,
		fontSize: font.xs,
		textAlign: "start",
	},
	leadOpenable: { width: tableLead.openable },
	leadInner: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		height: "100%",
	},
	// the row number and the checkbox share one slot: the checkbox shows on hover, focus or selection
	slot: {
		display: "grid",
		placeItems: "center",
		width: { default: 22, "@media (pointer: coarse)": density.control },
		height: { default: null, "@media (pointer: coarse)": "100%" },
	},
	// the header's checkbox: a fingertip reaches it like a row's
	headHit: {
		display: "inline-flex",
		verticalAlign: { default: null, "@media (pointer: coarse)": "middle" },
		position: "relative",
		// on a touch screen it fills the lead's first 44px column, as a row's checkbox does
		alignItems: "center",
		justifyContent: "center",
		width: { default: null, "@media (pointer: coarse)": density.control },
		height: { default: null, "@media (pointer: coarse)": density.control },
		"::after": { content: '""', position: "absolute", inset: collectionTouch.slotInset },
	},
	// a fingertip reaches the row's checkbox anywhere within 40px of it, not only on the 13px box
	hit: {
		position: "relative",
		"::after": { content: '""', position: "absolute", inset: collectionTouch.slotInset },
	},
	slotPart: { gridRow: "1", gridColumn: "1" },
	rowNumber: {
		opacity: {
			default: 1,
			// a touch screen has no hover to reveal the checkbox, so the checkbox shows instead
			"@media (hover: none)": 0,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
			[stylex.when.ancestor(":focus-within")]: 0,
			[stylex.when.ancestor("[aria-selected=true]")]: 0,
		},
	},
	revealed: {
		opacity: {
			default: 0,
			"@media (hover: none)": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":focus-within")]: 1,
			[stylex.when.ancestor("[aria-selected=true]")]: 1,
		},
	},
	check: { margin: 0, accentColor: color.accent, flexShrink: 0 },
	open: {
		flexShrink: 0,
		// on a touch screen the glyph sits in a whole target; the button draws nothing more there
		width: { default: 18, "@media (pointer: coarse)": density.control },
		height: { default: 18, "@media (pointer: coarse)": density.control },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		cursor: "pointer",
		fontSize: font.sm,
	},
	titleText: {
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
		minWidth: 0,
	},
	titleEmpty: { color: color.faint, fontWeight: weight.regular },
	// a level is narrower on a phone, so a nested title keeps its words
	indent: (depth: number) => ({
		flexShrink: 0,
		width: { default: `${depth * 20}px`, "@container (max-width: 559px)": `${depth * 12}px` },
	}),
	// a parent's fold button, or the room it takes beside a row with none, so nested titles line up
	fold: {
		flexShrink: 0,
		display: "inline-grid",
		placeItems: "center",
		width: 20,
		height: 20,
		marginInlineStart: `calc(-1 * ${space.xs})`,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		cursor: "pointer",
		transitionProperty: "rotate",
		transitionDuration: motion.fast,
	},
	foldClosed: { rotate: { default: "-90deg", ":dir(rtl)": "90deg" } },
	foldSpace: { flexShrink: 0, width: 16 },
	foldGlyph: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.75,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	prefix: {
		flexShrink: 0,
		color: color.faint,
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
	},
	cellButton: {
		flexShrink: 0,
		height: 22,
		paddingInline: space.sm,
		borderRadius: corner.tag,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: elevation.control,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		cursor: "pointer",
		whiteSpace: "nowrap",
	},
	input: {
		boxSizing: "border-box",
		width: "100%",
		height: "100%",
		margin: 0,
		paddingInline: space.md,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.fg,
		borderRadius: 0,
		backgroundColor: color.panel,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.base, "@media (pointer: coarse)": "1rem" },
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	form: { display: "contents" },
	trigger: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		width: "100%",
		height: "100%",
		padding: 0,
		paddingInline: space.md,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.fg,
		backgroundColor: "transparent",
		color: "inherit",
		font: "inherit",
		outline: { default: "none", ":focus": "2px solid transparent" },
		boxSizing: "border-box",
	},
	// the row of quiet buttons under the rows, held at the grid's start as it scrolls sideways
	addRow: {
		position: "sticky",
		insetInlineStart: 0,
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		width: "max-content",
		paddingBlock: space.xs,
		paddingInline: space.sm,
	},
	footer: {
		display: "flex",
		alignItems: "center",
		// in a narrow frame its notes take a second line, each kept whole
		flexWrap: "wrap",
		columnGap: space.md,
		minHeight: 32,
		boxSizing: "border-box",
		paddingBlock: space.xxs,
		whiteSpace: "nowrap",
		paddingInline: space.lg,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		color: color.faint,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
	},
	// fits inside a row's 31px under its hairline, so a loading row is as tall as a loaded one
	skeleton: {
		height: 10,
		marginBlock: 10,
		borderRadius: corner.tag,
		backgroundColor: color.hover,
	},
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	menu: {
		width: 240,
		overflow: "hidden",
		borderRadius: corner.popover,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
	},
	menuInput: {
		boxSizing: "border-box",
		width: "100%",
		height: density.field,
		paddingInline: space.lg,
		borderWidth: 0,
		borderBottomWidth: stroke.control,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	menuList: { maxHeight: 280, overflowY: "auto", overscrollBehavior: "contain", padding: space.xs },
	/** the one Enter picks while the menu itself has highlighted none */
	menuItemFound: { backgroundColor: color.hover },
	menuItem: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		height: density.control,
		paddingInline: space.md,
		borderRadius: `calc(${corner.control} - 2px)`,
		fontSize: font.sm,
		cursor: "default",
		outline: { default: "none", ":focus": "2px solid transparent" },
		// no fade: the highlight keeps up with the arrow keys
		backgroundColor: {
			default: "transparent",
			":is([data-highlighted])": color.hover,
		},
	},
	menuItemText: { flexGrow: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	menuCheck: { width: 14, color: color.muted, fontSize: font.sm },
	menuEmpty: { padding: space.md, color: color.faint, fontSize: font.sm },
	menuHead: {
		paddingInline: space.lg,
		paddingTop: space.md,
		color: color.muted,
		fontSize: font.xs,
		fontWeight: weight.medium,
	},
	menuMark: { width: 14, color: color.faint, fontSize: font.xs, textAlign: "center" },
})

// --- the component ---------------------------------------------------------------------------------------

const HANDLED = new Set([
	"ArrowDown",
	"ArrowUp",
	"ArrowLeft",
	"ArrowRight",
	"PageDown",
	"PageUp",
	"Home",
	"End",
	"Enter",
	"F2",
	" ",
	"Escape",
	"Delete",
	"Backspace",
])

/**
 * The letters the grid answers with Ctrl or ⌘ held: select all, copy, cut, fill down, undo, redo.
 * Mod+V is not among them: it is left to the browser, which then fires the paste event the grid
 * reads. Every other modified letter is the page's or the browser's (see `someoneElses`).
 */
const MOD_LETTERS: ReadonlySet<string> = new Set(["a", "c", "x", "d", "z", "y"])

/**
 * Whether the grid holds steps of its own to take back or bring again. With none, Mod+Z and Mod+Y
 * are the page's undo, as everywhere else; with any, they stay the grid's, since the grid's own
 * undo writes to the board and the page's would take that back again.
 */
type GridSteps = boolean

const stepsOf = (model: {
	readonly history: ReadonlyArray<unknown>
	readonly future: ReadonlyArray<unknown>
	readonly dropped: { readonly _tag: string }
}): GridSteps =>
	model.history.length > 0 || model.future.length > 0 || model.dropped._tag === "Dropped"

/** Mod+Z or Mod+Y on a grid with no steps of its own: left to the page. */
const notTheGrids = (steps: GridSteps, { key, ctrl, meta }: Html.KeyPayload) =>
	!steps && (ctrl || meta) && ["z", "y"].includes(key.toLowerCase())

const gridKey = (steps: GridSteps) => (press: Html.KeyPayload) => {
	const { key, shift, alt, ctrl, meta, editable } = press
	return !editable &&
		!someoneElses({ key, ctrl, meta }, MOD_LETTERS) &&
		!notTheGrids(steps, press) &&
		(HANDLED.has(key) || (key.length === 1 && !alt))
		? DataGridMessage.PressedKey({ key, shift, alt, mod: ctrl || meta })
		: undefined
}

export const DataGrid = /* @__PURE__ */ Html.component({
	name: "DataGrid",
	props: DataGridProps,
	model: DataGridModel,
	message: DataGridMessage,
	events: DataGridEvents,
	reads: { locale: localeSource, toast: { provider: ToastProvider, optional: true }, direction },
	slots: ["empty", "actions"],
	restore: (model) => ({
		...model,
		replaying: false,
		nonce: makeRequestNonce(),
		wanted: null,
		making: null,
		editing: null,
		shortcut: null,
		draft: "",
		query: "",
		scroll: null,
		resizing: null,
		armed: false,
		peek: null,
		selecting: false,
		targets: [],
		dragging: null,
		landing: null,
		calcMenu: null,
	}),
})
	.make({
		init: () => ({
			nonce: makeRequestNonce(),
			seq: 0,
			focus: null,
			selected: [],
			anchor: null,
			wanted: null,
			making: null,
			editing: null,
			shortcut: null,
			draft: "",
			query: "",
			pending: [],
			dismissed: [],
			toasted: [],
			scroll: null,
			resizing: null,
			armed: false,
			columnMenu: null,
			calcMenu: null,
			collapsed: [],
			peek: null,
			range: null,
			selecting: false,
			targets: [],
			history: [],
			future: [],
			dragging: null,
			landing: null,
			said: "",
			coarse: false,
			dropped: NOTHING_DROPPED,
		}),
		onPropsChange: (props, previous) =>
			props.rowPaste?.made !== undefined && props.rowPaste.made.key !== previous.rowPaste?.made?.key
				? DataGridMessage.MadeRows(props.rowPaste.made)
				: props.focusRecord !== undefined && (props.focusAsks ?? 0) !== (previous.focusAsks ?? 0)
					? DataGridMessage.AskedFocus({ item: props.focusRecord })
					: !Equal.equals(props.view?.sort ?? [], previous.view?.sort ?? [])
						? DataGridMessage.ChangedSort()
						: props.focusRecord !== undefined && props.records !== previous.records
							? DataGridMessage.CheckedWanted()
							: props.selectionScope !== previous.selectionScope
								? DataGridMessage.ClickedClearSelection()
								: undefined,
		subscriptions: ($) => [
			DataGridAgent($),
			RefusalToasts(untoasted($.model.pending, $.props.outcomes, $.model.toasted), (requests) =>
				DataGridMessage.RefusedEdits({ requests }),
			),
			// the dropped words' toast offers Undo while they can still come back
			$.model.dropped._tag === "Dropped" &&
				onToastAction(droppedUndoEvent($.model.nonce), () => DataGridMessage.PressedDroppedUndo()),
		],
		// the grid's own update, then one rule after every message: dropped words are forgotten once
		// anything is edited or the focus leaves their cell
		update: (grid, message) =>
			grid.combine(
				($) => {
					const model = $.model
					const props = withLeftBehind($.props, model)
					const layout = layoutOf(withLocale($, props), model.collapsed)
					const pending = prunePending(
						model.pending,
						$.props.records,
						props.outcomes,
						model.dismissed,
					)
					const editable = (itemId: string, key: string) => {
						const item = layout.byId.get(itemId)
						return (
							item !== undefined &&
							propertyOf(props, key) !== undefined &&
							lockedReason(props, item, key) === undefined
						)
					}
					// the open editor's row or column, which someone took away: it stays, and nothing sends to it
					const left = leftBehind(model, $.props)
					/**
					 * What Enter, Tab or a click away does in such a cell: its words stay in the editor,
					 * the cell says why, and a toast counts it among the cells left out and offers to copy them
					 */
					const leftWords = (left: LeftBehind, value: Value) => {
						const words = inputText(value)
						return $.evolve({
							said: staysSaid(left),
						}).send(
							ToastProvider,
							showToast({
								id: `archived:${model.nonce}.${model.seq}`,
								title: t($, "table.couldnTVerbEvery", { verb: "save" }),
								description: `1 cell left out: 1 ${left.where}. Yours was: ${words}`,
								variant: "danger",
								timeout: UNTIL_CLOSED,
								action: { label: "Copy", event: COPY_WORDS, detail: [words] },
							}),
						)
					}
					/** asks for the view with `change` applied */
					const requestView = (change: Partial<View>) =>
						$.emit(DataGridEvents.RequestedView({ view: { ...layout.view, ...change } }))

					/**
					 * the new values of several cells, one request each; cells that refuse or don't change are
					 * skipped. The batch goes on the undo stack (or, for an undo, on the redo stack).
					 */
					const commitMany = (
						edits: ReadonlyArray<{
							readonly item: string
							readonly key: string
							readonly value: Value
						}>,
						close: boolean,
						mode: "edit" | "undo" | "redo" = "edit",
					) => {
						let seq = model.seq
						const next: Array<Edit> = []
						const changes: Array<Change> = []
						for (const e of edits) {
							const item = layout.byId.get(e.item)
							const property = propertyOf(props, e.key)
							if (item === undefined || property === undefined || !editable(e.item, e.key)) {
								continue
							}
							if (invalidValue(property, e.value) !== undefined) {
								continue
							}
							const before = shownValue(model, props, item, e.key)
							if (sameValue(before, e.value)) {
								continue
							}
							// from what the person saw as the editor opened, when this is that cell; else from now. A menu
							// of several choices stays open and shows the cell as it is, so each pick is from that: from
							// the opening, the second pick would name a value the first already changed
							const opened = picksMany(property) ? null : model.editing
							const seen =
								opened !== null &&
								opened.item === e.item &&
								opened.key === e.key &&
								"seen" in opened
									? opened.seen
									: before
							next.push({
								request: `${model.nonce}.${seq}`,
								item: e.item,
								key: e.key,
								value: e.value,
								before: seen,
							})
							changes.push({ item: e.item, key: e.key, before, after: e.value })
							seq++
						}
						const closed = close
							? { editing: null, shortcut: null, draft: "", query: "", targets: [] }
							: {}
						const push = (stack: ReadonlyArray<ReadonlyArray<Change>>) =>
							changes.length === 0 ? stack : [...stack, changes].slice(-HISTORY)
						const stacks =
							mode === "edit"
								? { history: push(model.history), future: changes.length === 0 ? model.future : [] }
								: mode === "undo"
									? { history: model.history.slice(0, -1), future: push(model.future) }
									: { history: push(model.history), future: model.future.slice(0, -1) }
						let step = $.evolve({
							...closed,
							...stacks,
							seq,
							pending: [...pending, ...next],
							said: next.length > 0 ? "" : model.said,
						})
						for (const e of next) {
							step = step.emit(DataGridEvents.RequestedEdit(e))
						}
						return step
					}

					/**
					 * like commitMany, for a paste or a fill: the cells whose field can't take their value keep
					 * theirs, and a sentence (and a toast) says which and why
					 */
					const commitReporting = (
						edits: ReadonlyArray<{
							readonly item: string
							readonly key: string
							readonly value: Value
						}>,
						verb: string,
						/** the words of the cells of the paste that had no column to go in */
						outside: ReadonlyArray<string> = [],
					) => {
						// the edits commitMany leaves alone, and why: a row that is gone, a locked or archived cell
						const gone = edits.filter(
							(e) => !layout.byId.has(e.item) || propertyOf(props, e.key) === undefined,
						)
						const locked = edits.filter(
							(e) =>
								layout.byId.has(e.item) &&
								propertyOf(props, e.key) !== undefined &&
								!editable(e.item, e.key),
						)
						const lockedIn = [
							...new Set(locked.map((e) => propertyOf(props, e.key)?.label ?? e.key)),
						]
						const left = gone.length + locked.length + outside.length
						const leftOut =
							left === 0
								? ""
								: `${left === 1 ? "1 cell" : `${left} cells`} left out: ${[
										...(locked.length === 0
											? []
											: [`${locked.length} locked or archived (${lockedIn.join(", ")})`]),
										...(gone.length === 0 ? [] : [`${gone.length} in a row that is gone`]),
										...(outside.length === 0
											? []
											: [`${outside.length} with no column to go in${named(outside)}`]),
									].join(", ")}.`
						// a single cell given up has its words said, as they are nowhere else
						const only = edits.length === 1 && left === 1 ? edits[0] : undefined
						const yours =
							only === undefined || only.value === null ? "" : ` Yours was: ${String(only.value)}`
						const bad = edits.flatMap((e) => {
							const property = propertyOf(props, e.key)
							return property !== undefined &&
								editable(e.item, e.key) &&
								invalidValue(property, e.value) !== undefined
								? [{ ...e, property }]
								: []
						})
						const step = commitMany(edits, false)
						const first = bad[0]
						if (first === undefined && leftOut === "") {
							return step
						}
						if (first === undefined) {
							const said = `${leftOut}${yours}`
							return step.evolve({ said }).send(
								ToastProvider,
								showToast({
									id: `${verb}:${model.nonce}.${model.seq}`,
									title: t($, "table.couldnTVerbEvery", { verb }),
									description: said,
									variant: "danger",
									...(yours !== "" && { timeout: UNTIL_CLOSED }),
								}),
							)
						}
						const fields = [...new Set(bad.map((b) => b.property.label))]
						const why = fields
							.flatMap((label) =>
								bad
									.filter((b) => b.property.label === label)
									.slice(0, 1)
									.map((b) => takesText(b.property, b.value)),
							)
							.join(" ")
						const row = layout.byId.get(first.item)
						const said =
							bad.length === 1
								? `${why} ${row?.prefix ?? recordName(row)} kept its ${first.property.label.toLowerCase()}.`
								: `${why} ${bad.length} of ${edits.length} cells kept their values.`
						const saidAll = leftOut === "" ? said : `${said} ${leftOut}`
						return step.evolve({ said: saidAll }).send(
							ToastProvider,
							showToast({
								id: `${verb}:${model.nonce}.${model.seq}`,
								title: t($, "table.couldnTVerbEvery", { verb }),
								description: saidAll,
								variant: "danger",
							}),
						)
					}

					/** puts the newest batch back (undo), or applies the newest undone one again (redo) */
					/** the cells of a batch put back as it left them: one someone changed since is left alone */
					const wordsToPut = (batch: ReadonlyArray<Change>) =>
						batch.flatMap((c) => {
							const item = layout.byId.get(c.item)
							const now = item === undefined ? undefined : shownValue(model, props, item, c.key)
							// a cell left empty is empty however it reads back: a cleared name is "", not null
							return item !== undefined &&
								(sameValue(now, c.after) || (isEmpty(now) && isEmpty(c.after)))
								? [{ item: c.item, key: c.key, value: c.before }]
								: []
						})

					const replay = (mode: "undo" | "redo") => {
						const batch = (mode === "undo" ? model.history : model.future).at(-1)
						if (batch === undefined || props.readOnly !== undefined || model.replaying === true) {
							return $.model
						}
						// a row added here: Undo archives it, and Redo restores it
						const rows = batch.filter((c) => c.made !== undefined)
						const made = rows.map((c) => c.item)
						// the words of a paste that also made rows go back with them, in the same step
						const words = batch.filter((c) => c.made === undefined)
						if (made.length > 0) {
							// A paste belongs to the board, including rows hidden by a filter or not loaded here.
							const from = rows[0]?.made
							const asked =
								typeof from === "string"
									? made
									: made.filter((id) => layout.byId.has(id) === (mode === "undo"))
							// the other half of a paste: its words put back (or put again) as a batch of their own does,
							// the rows then joining the batch it leaves on the other stack
							const step =
								words.length === 0
									? $.evolve({
											history:
												mode === "undo" ? model.history.slice(0, -1) : [...model.history, batch],
											future:
												mode === "undo" ? [...model.future, batch] : model.future.slice(0, -1),
											editing: null,
											draft: "",
											targets: [],
										})
									: commitMany(wordsToPut(words), true, mode).evolve({
											editing: null,
											draft: "",
											targets: [],
											[mode === "undo" ? "future" : "history"]: (
												stack: ReadonlyArray<ReadonlyArray<Change>>,
											) => {
												const own = mode === "undo" ? model.future : model.history
												return stack.length > own.length
													? [...stack.slice(0, -1), [...(stack.at(-1) ?? []), ...rows]]
													: [...stack, rows]
											},
										})
							if (asked.length === 0) {
								return step
							}
							const asking =
								typeof from === "string"
									? step
											.evolve({ replaying: true })
											.emit(DataGridEvents.RequestedUndoRows({ from, items: asked }))
									: step.emit(
											DataGridEvents.RequestedArchive({ items: asked, archived: mode === "undo" }),
										)
							// the row going takes the focus with it, and the next Undo would then be the page's, which
							// takes back the row's archiving: the focus goes to the row beside it, so the key stays here
							const first = layout.cells[0]
							const near =
								mode === "undo"
									? layout.visible.find((each) => !asked.includes(each.id))
									: undefined
							return near === undefined || first === undefined
								? asking
								: asking
										.evolve({ focus: { item: near.id, key: first }, range: null })
										.run(focusCell(near.id, first))
						}
						// a batch on either stack is what it changed, so both put `before` back; a cell someone
						// changed since is left alone
						const edits = wordsToPut(batch)
						const step = commitMany(edits, true, mode).evolve({
							editing: null,
							draft: "",
							targets: [],
						})
						const first = edits[0]
						const row = first === undefined ? undefined : layout.at.get(first.item)
						return first === undefined || row === undefined || !layout.cells.includes(first.key)
							? step
							: step
									.evolve({
										focus: { item: first.item, key: first.key },
										range: null,
										scroll: {
											target: { _tag: "Key", key: rowKey(first.item) },
											align: "nearest",
											id: model.seq,
										},
									})
									.run(focusCell(first.item, first.key))
					}

					/** the other rows an edit of this cell also writes: the range's in its column, or the selected rows */
					const bulkTargets = (itemId: string, key: string): ReadonlyArray<string> => {
						if (key === TITLE) {
							return []
						}
						const range = rangeOf(model, layout)
						const rows =
							range !== null &&
							!range.single &&
							range.keys.includes(key) &&
							range.rows.some((r) => r.id === itemId)
								? range.rows.map((r) => r.id)
								: shortcutTargets(itemId, visibleSelection(model, layout))
						return rows.filter((id) => id !== itemId && editable(id, key))
					}

					const commit = (itemId: string, key: string, value: Value, refocus: boolean) => {
						if (left !== undefined && model.editing?.item === itemId) {
							return leftWords(left, value)
						}
						const rows =
							model.editing?.item === itemId && model.editing.key === key ? model.targets : []
						const step = commitMany(
							[itemId, ...rows].map((id) => ({ item: id, key, value })),
							true,
						)
						return refocus ? step.run(focusCell(itemId, key)) : step
					}

					/**
					 * The newest of these refused edits whose words go back in its cell's editor, to send again
					 * or copy: one typed in an input, while no editor is open, in a cell that still holds what
					 * they were typed over. A cell someone else wrote meanwhile shows theirs, and its refusal
					 * says so: its editor stays shut.
					 */
					const keptBack = (requests: ReadonlyArray<string>) => {
						const refused = new Set(requests)
						if (model.editing !== null) {
							return undefined
						}
						for (let i = model.pending.length - 1; i >= 0; i--) {
							const edit = model.pending[i]
							if (edit === undefined || !refused.has(edit.request)) {
								continue
							}
							const item = layout.byId.get(edit.item)
							const property = propertyOf(props, edit.key)
							if (item === undefined || property === undefined || !editable(edit.item, edit.key)) {
								continue
							}
							if (edit.key !== TITLE && editorOf(property) !== "input") {
								continue
							}
							const held = readValue(item, edit.key)
							if (edit.before !== undefined && !sameValue(held, edit.before)) {
								continue
							}
							return {
								request: edit.request,
								item: edit.item,
								key: edit.key,
								seen: held,
								draft: inputText(edit.value),
							}
						}
						return undefined
					}

					/** starts editing a cell: the menu for choices, an input for the rest, a toggle for a checkbox */
					const edit = (itemId: string, key: string, typed?: string, also: Reached = {}) => {
						const item = layout.byId.get(itemId)
						const property = propertyOf(props, key)
						if (item === undefined || property === undefined || !editable(itemId, key)) {
							return $.evolve({ focus: { item: itemId, key } })
						}
						const editor = key === TITLE ? "input" : editorOf(property)
						const targets = bulkTargets(itemId, key)
						const at = props.fields.indexOf(property)
						const field = at < 0 ? undefined : { at, property }
						const everyRow = (value: Value) =>
							commitMany(
								[itemId, ...targets].map((id) => ({ item: id, key, value })),
								false,
							)
						if (editor === "toggle") {
							return typed === undefined
								? everyRow(shownValue(model, props, item, key) !== true)
								: $.model
						}
						if (editor === "menu") {
							// a digit on a rating sets it, as a spreadsheet's star column does
							if (property.kind === "rating" && typed !== undefined && /^\d$/u.test(typed)) {
								const stars = Number(typed)
								return invalidValue(property, stars) === undefined ? everyRow(stars) : $.model
							}
							const opened = $.evolve({
								focus: { item: itemId, key },
								editing: {
									item: itemId,
									key,
									seen: shownValue(model, props, item, key),
									row: item,
									field,
								},
								shortcut: null,
								targets,
								query: typed ?? "",
							})
							return property.searched === true
								? opened.emit(DataGridEvents.RequestedOptions({ key, query: typed ?? "" }))
								: opened
						}
						if (editor === "none") {
							return $.evolve({ focus: { item: itemId, key }, ...also })
						}
						return $.evolve({
							focus: { item: itemId, key },
							editing: {
								item: itemId,
								key,
								seen: shownValue(model, props, item, key),
								row: item,
								field,
							},
							shortcut: null,
							targets,
							draft: typed ?? inputText(shownValue(model, props, item, key)),
							...also,
						}).run(focusEditor())
					}

					/**
					 * goes to a row that is laid out: its first cell, and ready to type where the app asks for
					 * that, with what was typed since New row was pressed (and saved, if Enter was pressed)
					 */
					const goTo = (item: string) => {
						const first = layout.cells[0]
						if (first === undefined) {
							return $.model
						}
						const held = model.making
						// the row is brought into view, so a long grid draws it and its cell can take focus
						const toRow = {
							making: null,
							scroll: {
								target: { _tag: "Key" as const, key: rowKey(item) },
								align: "nearest" as const,
								id: model.seq,
							},
							seq: model.seq + 1,
						}
						if (props.focusEdit !== true || !editable(item, first)) {
							return $.evolve({ focus: { item, key: first }, range: null, ...toRow }).run(
								focusCell(item, first),
							)
						}
						const property = propertyOf(props, first)
						if (held !== null && held.entered && held.text !== "" && property !== undefined) {
							// a name and Enter, both before the row was here: saved, as in its editor
							return commit(item, first, parseInput(property, held.text), false)
								.evolve({ focus: { item, key: first }, range: null, ...toRow })
								.run(focusCell(item, first))
						}
						return edit(
							item,
							first,
							held === null || held.text === "" ? undefined : held.text,
							toRow,
						)
					}

					/**
					 * goes to a row (`goTo`); one the app just added for this reader goes on the undo stack too, before
					 * the name saved with it, so Undo takes back the name, then the row
					 */
					const askFor = (item: string) => {
						if (props.focusEdit !== true) {
							return goTo(item)
						}
						const made: ReadonlyArray<Change> = [
							{ item, key: "", before: null, after: null, made: true },
						]
						const step = goTo(item)
						// the model itself, when nothing was done
						if (!("evolve" in step)) {
							return step
						}
						return step.evolve({
							// the name saved with the row, if any, is the newest batch: the row goes under it
							history: (stack) =>
								(stack.length > model.history.length
									? [...stack.slice(0, -1), made, ...stack.slice(-1)]
									: [...stack, made]
								).slice(-HISTORY),
							future: [],
						})
					}

					/** a shortcut's key on a row: the field's picker on the focused row, for every target row */
					const openShortcut = (
						field: string,
						itemId: string,
						back: NonNullable<DataGridModel["focus"]>,
					) => {
						const property = props.fields.find((f) => f.key === field)
						const item = layout.byId.get(itemId)
						if (property === undefined || item === undefined) {
							return $.model
						}
						const targets = shortcutTargets(itemId, visibleSelection(model, layout)).filter((id) =>
							editable(id, field),
						)
						if (targets.length === 0) {
							return $.model
						}
						const editor = editorOf(property)
						if (editor === "toggle") {
							const next = shownValue(model, props, item, field) !== true
							return commitMany(
								targets.map((id) => ({ item: id, key: field, value: next })),
								false,
							)
						}
						const anchor = layout.cells.includes(field) ? field : TITLE
						if (editor === "menu") {
							return $.evolve({
								focus: back,
								editing: { item: itemId, key: anchor },
								shortcut: { field, targets },
								targets: [],
								query: "",
							})
						}
						// a text-like field edits in its cell, when the view shows it
						return editor === "input" && anchor === field ? edit(itemId, field) : $.model
					}

					const changeSelection = (selected: ReadonlyArray<string>, anchor: string | null) => {
						const next = [...new Set(selected)]
						const step = $.evolve({ selected: next, anchor, pending })
						return sameValue(next, model.selected)
							? step
							: step.emit(DataGridEvents.Selected({ items: next }))
					}

					const toggleOne = (itemId: string, shift: boolean) => {
						if (props.selectable === false || !layout.index.has(itemId)) {
							return $.model
						}
						if (shift && model.anchor !== null) {
							const a = layout.index.get(model.anchor) ?? 0
							const b = layout.index.get(itemId) ?? 0
							const span = layout.order.slice(Math.min(a, b), Math.max(a, b) + 1).map((i) => i.id)
							return changeSelection([...model.selected, ...span], model.anchor)
						}
						return model.selected.includes(itemId)
							? changeSelection(
									model.selected.filter((id) => id !== itemId),
									itemId,
								)
							: changeSelection([...model.selected, itemId], itemId)
					}

					const card = props.peek !== "sheet"

					/** moves focus to an entry (a row or a group's header; the column header at -1) and a cell */
					const moveTo = (row: number, key: string) => {
						if (row < 0) {
							return $.evolve({ focus: { item: HEADER, key }, range: null }).run(
								focusCell(HEADER, key),
							)
						}
						const entry = layout.entries[Math.min(layout.entries.length - 1, row)]
						if (entry === undefined) {
							return $.evolve({})
						}
						const id = entry._tag === "Group" ? groupKey(entry.group.value) : entry.item.id
						return $.evolve({
							focus: { item: id, key },
							range: null,
							// the peek card follows focus while it's open
							...(card && model.peek !== null && entry._tag !== "Group" ? { peek: id } : {}),
							scroll: {
								target: { _tag: "Key", key: layout.keys[layout.at.get(id) ?? 0] ?? "" },
								align: "nearest",
								id: model.seq,
							},
							seq: model.seq + 1,
						}).run(focusCell(id, key))
					}

					/** stretches the cell range from its corner to a body row and column, as Shift+Arrow does */
					const extendTo = (
						row: number,
						key: string,
						anchor: NonNullable<DataGridModel["focus"]>,
					) => {
						const target = layout.visible[Math.max(0, Math.min(layout.visible.length - 1, row))]
						if (target === undefined) {
							return $.model
						}
						return $.evolve({
							focus: { item: target.id, key },
							range: model.range ?? anchor,
							scroll: {
								target: { _tag: "Key", key: rowKey(target.id) },
								align: "nearest",
								id: model.seq,
							},
							seq: model.seq + 1,
						}).run(focusCell(target.id, key))
					}

					/** the range as tab-separated text, a row per line */
					const rangeText = (range: Range) =>
						writeTsv(
							range.rows.map((row) =>
								range.keys.map((key) => {
									const property = propertyOf(props, key)
									return property === undefined
										? ""
										: copiedText(
												property,
												shownValue(model, props, row, key),
												localeOf($, props.locale),
											)
								}),
							),
						)

					/** empties every cell of the range a person can edit */
					const clearRange = (range: Range) =>
						commitMany(
							range.rows.flatMap((row) =>
								range.keys.flatMap((key) => {
									const property = propertyOf(props, key)
									return property === undefined || key === TITLE
										? []
										: [{ item: row.id, key, value: property.kind === "attachment" ? [] : null }]
								}),
							),
							false,
						)

					/** the field order with one column moved before or after another, or null when it can't move there */
					const columnOrder = (
						key: string,
						on: string,
						after: boolean,
					): ReadonlyArray<string> | null => {
						if (props.movable !== true || key === on || key === TITLE || on === TITLE) {
							return null
						}
						const order = visibleFields(props.fields, { ...layout.view, hidden: [] })
							.map((f) => f.key)
							.filter((k) => k !== key)
						const at = order.indexOf(on)
						if (at < 0 || !props.fields.some((f) => f.key === key)) {
							return null
						}
						order.splice(after ? at + 1 : at, 0, key)
						return order
					}

					const toggleGroup = (group: string, open?: boolean) => {
						const closed = model.collapsed.includes(group)
						if (open !== undefined && open === !closed) {
							return $.model
						}
						return $.evolve({
							collapsed: closed
								? model.collapsed.filter((g) => g !== group)
								: [...model.collapsed, group],
						})
					}

					const resizeBy = (key: string, delta: number) => {
						const column = layout.columns.find((c) => c.key === key)
						if (column === undefined || props.resizable !== true) {
							return $.model
						}
						const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, widthOf(model, column) + delta))
						return requestView({ widths: { ...layout.view.widths, [key]: width } })
					}

					const runCellAction = (itemId: string, key: string, action: string) =>
						layout.byId.get(itemId)?.cells?.[key]?.action?.id === action
							? $.emit(DataGridEvents.RequestedCellAction({ item: itemId, key, action }))
							: $.model

					/** closes whatever menu editor is open and puts focus back where it was */
					const closeMenu = () => {
						if (model.editing === null) {
							return $.model
						}
						const back = model.focus ?? model.editing
						return $.evolve({ editing: null, shortcut: null, query: "", targets: [] }).run(
							focusCell(back.item, back.key),
						)
					}

					const submitDraft = () => {
						if (model.editing === null) {
							return $.model
						}
						const { item, key } = model.editing
						const property = propertyOf(props, key)
						if (property === undefined) {
							return $.evolve({ editing: null })
						}
						const value = parseInput(property, model.draft)
						if (key !== TITLE && invalidValue(property, value) !== undefined) {
							return $.evolve({ said: takesText(property, value) })
						}
						// Enter saves and moves down a row, as a spreadsheet does. On the last row there is none
						// below: it saves and stays. Only New row makes a row, never Enter
						if (left !== undefined) {
							return leftWords(left, value)
						}
						const below = layout.visible[(layout.row.get(item) ?? -2) + 1]
						const saved = commit(item, key, value, below === undefined)
						return below === undefined
							? saved
							: saved
									.evolve({
										focus: { item: below.id, key },
										range: null,
										scroll: {
											target: { _tag: "Key", key: rowKey(below.id) },
											align: "nearest",
											id: model.seq,
										},
									})
									.run(focusCell(below.id, key))
					}

					return DataGridMessage.match(message, {
						// focus arriving between a press and its click means the cell didn't have it: that click
						// focuses, not edits, even on the cell the grid last had focus on (as after an edit saved by
						// clicking away, when the next single-key shortcut must reach the grid, not a reopened editor)
						FocusedCell: ({ item, key }) =>
							model.focus?.item === item && model.focus.key === key && !model.armed
								? $.model
								: $.evolve({ focus: { item, key }, armed: false }),
						PressedCell: ({ item, key, shift }) =>
							shift === true &&
							model.focus !== null &&
							layout.row.has(model.focus.item) &&
							layout.row.has(item)
								? // Shift+click stretches a range from the focused cell
									$.evolve({ armed: false, range: model.range ?? model.focus, selecting: false })
								: $.evolve({
										armed:
											model.focus?.item === item &&
											model.focus.key === key &&
											model.editing === null,
										range: layout.row.has(item) ? { item, key } : null,
										selecting: layout.row.has(item),
									}),
						// a click on the focused cell opens its picker or flips its checkbox, as a database does; a
						// text, number or date cell edits on a double-click, Enter or typing, as a spreadsheet does
						ClickedCell: ({ item, key, shift }) => {
							const property = propertyOf(props, key)
							const opensOnClick =
								property !== undefined && key !== TITLE && editorOf(property) !== "input"
							// a finger has no Enter key and no dependable double tap: a tap on the cell that already
							// has the focus starts its edit, so the first tap picks a cell and the second writes in it
							// (`armed`: the press landed on the cell that already had the focus)
							return shift !== true && model.armed && (opensOnClick || model.coarse)
								? edit(item, key)
								: $.evolve({ focus: { item, key } })
						},
						ClickedRowNumber: ({ item }) =>
							layout.row.has(item)
								? $.evolve({ focus: { item, key: TITLE }, range: null }).run(focusCell(item, TITLE))
								: $.model,
						CompletedMeasurePointer: ({ coarse }) =>
							coarse === model.coarse ? $.model : $.evolve({ coarse }),
						ClickedDismissNotice: () => $.evolve({ said: "" }),
						PressedDroppedUndo: () =>
							model.dropped._tag === "Dropped" && stillDropped(model)
								? edit(model.dropped.item, model.dropped.key, model.dropped.text)
								: $.model,
						PressedEditorUndo: () => {
							if (model.editing === null) {
								return $.model
							}
							const { item, key } = model.editing
							const closed = $.evolve({ editing: null, draft: "", query: "", targets: [] })
							// a row just added is not taken back from inside its cell: the editor only closes
							return model.history.length === 0 ||
								model.history.at(-1)?.some((c) => c.made !== undefined)
								? closed.run(focusCell(item, key))
								: replay("undo")
						},
						EnteredCell: ({ item, key }) =>
							!model.selecting ||
							!layout.row.has(item) ||
							(model.focus?.item === item && model.focus.key === key)
								? $.model
								: $.evolve({ focus: { item, key }, armed: false }),
						ReleasedPointer: () => {
							if (!model.selecting) {
								return $.model
							}
							const step = $.evolve({ selecting: false })
							const focus = model.focus
							// the pointer stretched a range: focus follows its far corner, so keys go on from there
							return focus !== null &&
								model.range !== null &&
								(model.range.item !== focus.item || model.range.key !== focus.key)
								? step.run(focusCell(focus.item, focus.key))
								: step
						},
						DoubleClickedCell: ({ item, key }) => edit(item, key),
						PressedKey: ({ key, shift, alt, mod }) => {
							const focus = effectiveFocus(layout, model.focus)
							const row = focus.item === HEADER ? -1 : (layout.at.get(focus.item) ?? 0)
							const col = Math.max(0, layout.cells.indexOf(focus.key))
							const onHeader = focus.item === HEADER
							const entry = onHeader ? undefined : layout.entries[row]
							const onGroup = entry?._tag === "Group" ? entry.group.value : undefined
							const item =
								onHeader || onGroup !== undefined ? undefined : layout.byId.get(focus.item)
							const lastRow = layout.entries.length - 1
							if (mod && key === "a") {
								return props.selectable === false
									? $.model
									: changeSelection(
											layout.order.map((i) => i.id),
											model.anchor,
										)
							}
							if (mod && (key === "c" || key === "x")) {
								const range = rangeOf(model, layout)
								if (range === null) {
									return $.model
								}
								const copy = CopyText.make({ text: rangeText(range) })
								return key === "x" && props.readOnly === undefined
									? clearRange(range).run(copy)
									: $.run(copy)
							}
							// Mod+Z first brings back words Escape dropped from this cell
							if (
								mod &&
								key === "z" &&
								!shift &&
								model.dropped._tag === "Dropped" &&
								stillDropped(model)
							) {
								return edit(model.dropped.item, model.dropped.key, model.dropped.text)
							}
							if (mod && (key === "z" || key === "y")) {
								return replay(key === "y" || shift ? "redo" : "undo")
							}
							if (mod && key === "d") {
								// fill down: the range's top row into the rows below it, or the row above into this cell
								const range = rangeOf(model, layout)
								if (range === null || props.readOnly !== undefined) {
									return $.model
								}
								const [top, ...below] = range.rows
								if (top === undefined) {
									return $.model
								}
								if (below.length === 0) {
									const above = layout.visible[(layout.row.get(top.id) ?? 0) - 1]
									return above === undefined
										? $.model
										: commitMany(
												range.keys.map((k) => ({
													item: top.id,
													key: k,
													value: shownValue(model, props, above, k),
												})),
												false,
											)
								}
								return commitMany(
									below.flatMap((row) =>
										range.keys.map((k) => ({
											item: row.id,
											key: k,
											value: shownValue(model, props, top, k),
										})),
									),
									false,
								)
							}
							if (mod && key === "Enter") {
								const action = item?.cells?.[focus.key]?.action
								return item === undefined || action === undefined
									? $.model
									: runCellAction(item.id, focus.key, action.id)
							}
							// the shared triage keys: j/k, x, Space and the field shortcuts
							// every configured shortcut is taken, so a key that opens nothing here never starts an edit
							const intent = onHeader
								? null
								: collectionIntent({ key, shift, alt, mod }, props.shortcuts ?? [])
							if (intent !== null) {
								switch (intent._tag) {
									case "Move": {
										const target = Math.max(0, Math.min(lastRow, row + intent.by))
										const step = moveTo(target, focus.key)
										const next = layout.entries[target]
										if (
											!intent.extend ||
											item === undefined ||
											next?._tag !== "Row" ||
											props.selectable === false
										) {
											return step
										}
										const anchor =
											model.anchor !== null && layout.index.has(model.anchor)
												? model.anchor
												: item.id
										const a = layout.index.get(anchor) ?? 0
										const b = layout.index.get(next.item.id) ?? 0
										const span = layout.order
											.slice(Math.min(a, b), Math.max(a, b) + 1)
											.map((i) => i.id)
										const selected = [...new Set([...model.selected, ...span])]
										return step
											.evolve({ selected, anchor })
											.emit(DataGridEvents.Selected({ items: selected }))
									}
									case "Select":
										return item === undefined ? $.model : toggleOne(item.id, false)
									case "Peek": {
										if (item === undefined) {
											return $.model
										}
										// Space on a checkbox still toggles it
										if (propertyOf(props, focus.key)?.kind === "checkbox") {
											return edit(item.id, focus.key)
										}
										// Space again closes the card
										return card && model.peek === item.id
											? $.evolve({ peek: null })
											: $.evolve({ peek: item.id, focus })
									}
									case "Shortcut":
										return item === undefined ||
											!liveShortcuts(props).some((s) => s.field === intent.field)
											? $.model
											: openShortcut(intent.field, item.id, focus)
								}
							}
							if (shift && !alt && !mod && item !== undefined && key.startsWith("Arrow")) {
								const at = layout.row.get(item.id) ?? 0
								const next =
									key === "ArrowDown" || key === "ArrowUp"
										? { row: at + (key === "ArrowDown" ? 1 : -1), key: focus.key }
										: {
												row: at,
												key:
													layout.cells[
														col + (inlineKey(key, $.reads.direction) === "ArrowRight" ? 1 : -1)
													] ?? focus.key,
											}
								return extendTo(next.row, next.key, focus)
							}
							switch (key) {
								case "ArrowDown":
									return moveTo(Math.min(lastRow, row + 1), focus.key)
								case "ArrowUp":
									return moveTo(row - 1, focus.key)
								case "ArrowLeft":
								case "ArrowRight": {
									const delta = inlineKey(key, $.reads.direction) === "ArrowRight" ? 1 : -1
									if (onHeader && alt && shift) {
										const neighbour = layout.cells[col + delta]
										const order =
											neighbour === undefined ? null : columnOrder(focus.key, neighbour, delta > 0)
										return order === null ? $.model : requestView({ order })
									}
									if (onHeader && alt) {
										return resizeBy(focus.key, delta * 16)
									}
									// on a group's header, Left folds it and Right opens it, as a tree does
									if (onGroup !== undefined) {
										return toggleGroup(onGroup, delta > 0)
									}
									// so do they on the title of a row with sub-items
									const nest = focus.key === TITLE ? layout.nested?.get(focus.item) : undefined
									if (nest !== undefined && nest.children > 0 && delta > 0 === nest.folded) {
										return toggleGroup(`r:${focus.item}`, delta > 0)
									}
									const next = layout.cells[col + delta]
									return next === undefined ? $.model : moveTo(row, next)
								}
								case "PageDown":
								case "PageUp":
									return moveTo(
										Math.max(
											onHeader ? -1 : 0,
											Math.min(lastRow, row + (key === "PageDown" ? 10 : -10)),
										),
										focus.key,
									)
								case "Home":
								case "End": {
									const edge = key === "Home" ? layout.cells[0] : layout.cells.at(-1)
									return edge === undefined
										? $.model
										: moveTo(mod ? (key === "Home" ? 0 : lastRow) : row, edge)
								}
								case "Enter":
								case "F2": {
									if (onHeader) {
										return key === "Enter"
											? requestView({ sort: nextSort(layout.view.sort, focus.key, shift) })
											: $.model
									}
									if (onGroup !== undefined) {
										return key === "Enter" ? toggleGroup(onGroup) : $.model
									}
									if (item === undefined) {
										return $.model
									}
									if (editable(item.id, focus.key)) {
										return edit(item.id, focus.key)
									}
									const action = item.cells?.[focus.key]?.action
									if (action !== undefined) {
										return runCellAction(item.id, focus.key, action.id)
									}
									return focus.key === TITLE && props.openable === true && key === "Enter"
										? $.emit(DataGridEvents.RequestedOpen({ item: item.id }))
										: $.model
								}
								case " ": {
									if (item === undefined) {
										return $.model
									}
									if (shift) {
										return toggleOne(item.id, false)
									}
									const property = propertyOf(props, focus.key)
									return property?.kind === "checkbox" ? edit(item.id, focus.key) : $.model
								}
								case "Delete":
								case "Backspace": {
									// rows picked by their numbers: the action keyed to Delete runs on them, as its bar button does
									const deletes = (props.actions ?? []).find((a) => a.key === "Delete")
									const picked =
										deletes === undefined
											? []
											: actionTargets(deletes, visibleSelection(model, layout))
									if (deletes !== undefined && picked.length > 0) {
										// the action ends the picking, as the bar's button does
										return changeSelection([], null).emit(
											DataGridEvents.RequestedAction({ action: deletes.id, items: picked }),
										)
									}
									const range = rangeOf(model, layout)
									if (range !== null && !range.single) {
										return clearRange(range)
									}
									const property = propertyOf(props, focus.key)
									return item === undefined ||
										property === undefined ||
										!editable(item.id, focus.key)
										? $.model
										: commitMany(
												[
													{
														item: item.id,
														key: focus.key,
														value: property.kind === "attachment" ? [] : null,
													},
												],
												false,
											)
								}
								case "Escape": {
									// the peek card goes first, then the range, then the selection
									if (card && model.peek !== null) {
										return $.evolve({ peek: null })
									}
									const range = rangeOf(model, layout)
									if (range !== null && !range.single) {
										return $.evolve({ range: null })
									}
									return model.selected.length > 0 ? changeSelection([], null) : $.model
								}
								default:
									// a printable character starts an edit with it, as a spreadsheet does
									return item !== undefined && key.length === 1 && !mod
										? edit(item.id, focus.key, key)
										: $.model
							}
						},
						ClickedSelect: ({ item, shift }) => toggleOne(item, shift),
						ClickedSelectAll: () =>
							changeSelection(
								model.selected.length === layout.order.length ? [] : layout.order.map((i) => i.id),
								null,
							),
						RequestedSelection: ({ items }) =>
							props.selectable === false
								? $.model
								: changeSelection(
										items.filter((id) => layout.byId.has(id)),
										items.at(-1) ?? null,
									),
						ClickedClearSelection: () => changeSelection([], null),
						ClickedAction: ({ action }) => {
							const asked = (props.actions ?? []).find((a) => a.id === action)
							const items =
								asked === undefined ? [] : actionTargets(asked, visibleSelection(model, layout))
							// the action ends the picking: the bar goes, so a second click on its place runs nothing
							return items.length === 0
								? $.model
								: changeSelection([], null).emit(DataGridEvents.RequestedAction({ action, items }))
						},
						ActivatedRow: ({ item }) =>
							layout.byId.has(item) && props.openable === true
								? $.emit(DataGridEvents.RequestedOpen({ item }))
								: $.model,
						ClickedHeader: ({ key, shift }) =>
							model.resizing === null
								? requestView({ sort: nextSort(layout.view.sort, key, shift === true) }).evolve({
										focus: { item: HEADER, key },
									})
								: $.model,
						ClickedSort: ({ key, direction }) =>
							propertyOf(props, key) === undefined
								? $.model
								: requestView({ sort: direction === null ? [] : [{ key, direction }] }),
						ClickedCellAction: ({ item, key, action }) => runCellAction(item, key, action),
						CommittedEdit: ({ item, key, value }) => commit(item, key, value, false),
						UpdatedDraft: ({ text }) => $.evolve({ draft: text }),
						SubmittedDraft: () => submitDraft(),
						PressedEditorKey: ({ key, shift }) => {
							if (model.editing === null) {
								return $.model
							}
							const { item, key: cell } = model.editing
							if (key === "Escape") {
								const shut = $.evolve({
									editing: null,
									draft: "",
									query: "",
									targets: [],
									said: "",
									focus: { item, key: cell },
								}).run(focusCell(item, cell))
								// words changed from what the cell showed: kept for Mod+Z, and said, where the page asks
								const opened = model.editing
								const changed = opened.seen !== undefined && model.draft !== inputText(opened.seen)
								return props.droppedNotice === undefined || !changed
									? shut
									: shut
											.evolve({ dropped: { _tag: "Dropped", item, key: cell, text: model.draft } })
											.send(
												ToastProvider,
												showToast({
													id: droppedToastId(model.nonce),
													title: props.droppedNotice.title,
													action: {
														label: props.droppedNotice.undo,
														event: droppedUndoEvent(model.nonce),
													},
												}),
											)
							}
							if (key !== "Tab") {
								return $.model
							}
							// Tab saves and moves to the next cell, as a spreadsheet does
							const property = propertyOf(props, cell)
							const col = layout.cells.indexOf(cell)
							const next = layout.cells[col + (shift ? -1 : 1)] ?? cell
							const value = property === undefined ? null : parseInput(property, model.draft)
							if (left !== undefined && property !== undefined) {
								return leftWords(left, value)
							}
							const step =
								property === undefined ||
								model.shortcut !== null ||
								(cell !== TITLE && editorOf(property) === "menu")
									? $.evolve({ editing: null, shortcut: null, query: "", targets: [] })
									: commitMany(
											[item, ...model.targets].map((id) => ({ item: id, key: cell, value })),
											true,
										)
							return step.evolve({ focus: { item, key: next } }).run(focusCell(item, next))
						},
						BlurredEditor: () => {
							if (model.editing === null || model.shortcut !== null) {
								return $.model
							}
							const property = propertyOf(props, model.editing.key)
							if (
								property === undefined ||
								(model.editing.key !== TITLE && editorOf(property) === "menu")
							) {
								return $.model
							}
							const { item, key } = model.editing
							const value = parseInput(property, model.draft)
							// left with words its field can't take: the cell keeps what it had, and says so
							return key !== TITLE && invalidValue(property, value) !== undefined
								? commitReporting([{ item, key, value }], "save").evolve({
										editing: null,
										draft: "",
										targets: [],
									})
								: commit(item, key, value, false)
						},
						RequestedCloseEditor: () => closeMenu(),
						PickedEditorOption: ({ value, checked }) => {
							if (model.editing === null) {
								return $.model
							}
							const field = model.shortcut?.field ?? model.editing.key
							const targets = model.shortcut?.targets ?? [model.editing.item, ...model.targets]
							const property = propertyOf(props, field)
							if (property === undefined) {
								return $.evolve({ editing: null, shortcut: null })
							}
							if (picksMany(property)) {
								// each row keeps its own other choices: the pick adds or removes this one
								const edits = targets.flatMap((id) => {
									const item = layout.byId.get(id)
									if (item === undefined) {
										return []
									}
									const current = shownValue(model, props, item, field)
									const list = isList(current) ? current : []
									const next =
										checked === false
											? list.filter((v) => v !== value)
											: [...list.filter((v) => v !== value), value]
									return [{ item: id, key: field, value: next }]
								})
								return commitMany(edits, false)
							}
							const picked: Value =
								value === NONE
									? null
									: property.kind === "relation"
										? [value]
										: choiceValue(property, value)
							const back = model.focus ?? model.editing
							return commitMany(
								targets.map((id) => ({ item: id, key: field, value: picked })),
								true,
							).run(focusCell(back.item, back.key))
						},
						RequestedEditorQuery: ({ query }) => {
							const key = model.editing?.key
							const typed = $.evolve({ query })
							return key !== undefined && propertyOf(props, key)?.searched === true
								? typed.emit(DataGridEvents.RequestedOptions({ key, query }))
								: typed
						},
						ClickedDismissRefusal: ({ request }) =>
							$.evolve({
								dismissed: [...model.dismissed.slice(-49), request],
								pending: pending.filter((e) => e.request !== request),
							}),
						ClickedCreate: ({ group }) =>
							props.create === undefined || props.readOnly !== undefined
								? $.model
								: group === undefined
									? // the row comes after a round trip: its name's keys are held, and focus stays here
										$.evolve({ making: { text: "", entered: false } })
											.emit(DataGridEvents.RequestedCreate({}))
											.run(HtmlCommand.focus(CreateButton, silent))
									: $.emit(DataGridEvents.RequestedCreate({ group })),
						HeldKey: ({ key }) => {
							const held = model.making
							if (held === null) {
								return $.model
							}
							return key === "Escape"
								? $.evolve({ making: null })
								: key === "Enter"
									? $.evolve({ making: { ...held, entered: true } })
									: held.entered
										? $.model
										: $.evolve({
												making: {
													...held,
													text:
														key === "Backspace"
															? Array.from(held.text).slice(0, -1).join("")
															: held.text + key,
												},
											})
						},
						LeftCreate: () => ($.model.making === null ? $.model : $.evolve({ making: null })),
						CompletedEditorFocus: ({ found, retry }) =>
							found || retry >= 3 || model.editing === null
								? $.model
								: $.run(
										HtmlCommand.waitForPaint(() =>
											DataGridMessage.CompletedEditorWait({ retry: retry + 1 }),
										),
									),
						CompletedEditorWait: ({ retry }) =>
							model.editing === null ? $.model : $.run(focusEditor(retry)),
						ToggledGroup: ({ group }) => toggleGroup(group),
						PastedText: ({ text }) => {
							if (text === "" || model.editing !== null || props.readOnly !== undefined) {
								return $.model
							}
							const range = rangeOf(model, layout)
							if (range === null) {
								return $.model
							}
							if (props.rowPaste?.state === "sending") {
								return $.evolve({
									said: "Wait for the previous paste to finish, then paste again.",
								})
							}
							if (props.rowPaste?.state === "retry") {
								return $.evolve({ said: "Retry or dismiss the previous paste, then paste again." })
							}
							const lines = readTsv(text)
							// one value pasted on a range fills all of it
							const only = lines.length === 1 && lines[0]?.length === 1 ? lines[0][0] : undefined
							if (!range.single && only !== undefined) {
								return commitReporting(
									range.rows.flatMap((item) =>
										range.keys.flatMap((key) => {
											const property = propertyOf(props, key)
											return property === undefined
												? []
												: [{ item: item.id, key, value: pastedValue(property, only) }]
										}),
									),
									"paste",
								)
							}
							const firstRow = range.rows[0]
							const row = firstRow === undefined ? 0 : (layout.row.get(firstRow.id) ?? 0)
							const col = layout.cells.indexOf(range.keys[0] ?? "")
							// a cell with no column to go in is counted; a line with no row makes one
							const outside: Array<string> = []
							const beyond: Array<Array<{ key: string; value: Value }>> = []
							const edits = lines.flatMap((line, r) =>
								line.flatMap((cell, c) => {
									const item = layout.visible[row + r]
									const key = layout.cells[col + c]
									const property = key === undefined ? undefined : propertyOf(props, key)
									if (key === undefined || property === undefined) {
										outside.push(cell)
										return []
									}
									const value = pastedValue(property, cell)
									if (item === undefined) {
										const line = beyond[r - (layout.visible.length - row)] ?? []
										line.push({ key, value })
										beyond[r - (layout.visible.length - row)] = line
										return []
									}
									return [{ item: item.id, key, value }]
								}),
							)
							const made =
								props.rowPaste === undefined ? [] : beyond.filter((cells) => cells.length > 0)
							// without a way to make rows, the cells past the last row are left out, and counted
							const unplaced =
								props.rowPaste === undefined
									? beyond.flatMap((cells) => cells.map((each) => inputText(each.value)))
									: []
							const step = commitReporting(edits, "paste", [...outside, ...unplaced])
							return made.length === 0
								? step
								: step
										.evolve({
											// the words put in the rows that were there are the paste's batch: the rows it makes join it
											history: (stack) =>
												stack.length > model.history.length
													? [
															...stack.slice(0, -1),
															(stack.at(-1) ?? []).map((change): Change => ({
																...change,
																pasted: true,
															})),
														]
													: stack,
										})
										.emit(DataGridEvents.RequestedRows({ rows: made }))
						},
						PressedResize: ({ key, x }) => {
							const column = layout.columns.find((c) => c.key === key)
							if (column === undefined || props.resizable !== true) {
								return $.model
							}
							const base = widthOf(model, column)
							return $.evolve({ resizing: { key, x, base, width: base } })
						},
						MovedResize: ({ x }) => {
							if (model.resizing === null) {
								return $.model
							}
							const width = Math.round(
								Math.max(
									MIN_WIDTH,
									Math.min(MAX_WIDTH, model.resizing.base + x - model.resizing.x),
								),
							)
							return $.evolve({ resizing: { ...model.resizing, width } })
						},
						ReleasedResize: () => {
							if (model.resizing === null) {
								return $.model
							}
							const { key, width, base } = model.resizing
							const step = $.evolve({ resizing: null })
							return width === base
								? step
								: step.emit(
										DataGridEvents.RequestedView({
											view: { ...layout.view, widths: { ...layout.view.widths, [key]: width } },
										}),
									)
						},
						ClickedAddColumn: () =>
							props.addColumn === undefined || props.readOnly !== undefined
								? $.model
								: $.emit(DataGridEvents.RequestedAddColumn()),
						ToggledCalcMenu: ({ key, open }) =>
							open
								? $.evolve({ calcMenu: key })
								: model.calcMenu === key
									? $.evolve({ calcMenu: null })
									: $.model,
						PickedCalculation: ({ key, calculation }) => {
							const property = propertyOf(props, key)
							if (props.calculate !== true || property === undefined) {
								return $.model
							}
							const { [key]: _, ...rest } = layout.view.calculations ?? {}
							const fits =
								calculation !== null && calculationsFor(property).some((c) => c === calculation)
							if (calculation !== null && !fits) {
								return $.model
							}
							return requestView({
								calculations: calculation === null ? rest : { ...rest, [key]: calculation },
							}).evolve({ calcMenu: null })
						},
						ToggledColumnMenu: ({ key, open }) =>
							open
								? $.evolve({ columnMenu: key })
								: model.columnMenu === key
									? $.evolve({ columnMenu: null })
									: $.model,
						ClickedColumnAction: ({ key, action }) =>
							propertyOf(props, key) === undefined ||
							!(props.columnActions ?? []).some((a) => a.id === action && offersOn(a, key))
								? $.model
								: $.evolve({ columnMenu: null }).emit(
										DataGridEvents.RequestedColumnAction({ key, action }),
									),
						ClickedHideColumn: ({ key }) =>
							props.hideable !== true ||
							!props.fields.some((f) => f.key === key) ||
							layout.view.hidden.includes(key)
								? $.model
								: requestView({ hidden: [...layout.view.hidden, key] }).evolve({
										columnMenu: null,
									}),
						ClickedFreezeColumn: ({ key }) => {
							if (props.freezable !== true) {
								return $.model
							}
							const at = layout.columns.findIndex((c) => c.key === key)
							if (at < 1) {
								return $.model
							}
							return requestView({ frozen: layout.frozen === at ? 0 : at }).evolve({
								columnMenu: null,
							})
						},
						StartedColumnDrag: ({ key }) =>
							props.movable === true ? $.evolve({ dragging: key }) : $.model,
						EndedColumnDrag: () => $.evolve({ dragging: null, landing: null }),
						DraggedColumnOver: ({ on, after }) => {
							if (
								model.dragging === null ||
								(model.landing?.on === on && model.landing.after === after)
							) {
								return $.model
							}
							return $.evolve({
								landing: columnOrder(model.dragging, on, after) === null ? null : { on, after },
							})
						},
						LeftColumn: ({ on }) =>
							model.landing?.on === on ? $.evolve({ landing: null }) : $.model,
						DroppedColumn: ({ key, on, after }) => {
							const order = columnOrder(key, on, after)
							const step = $.evolve({ dragging: null, landing: null })
							return order === null
								? step
								: step.emit(DataGridEvents.RequestedView({ view: { ...layout.view, order } }))
						},
						ClickedUndo: () => replay("undo"),
						ClickedRedo: () => replay("redo"),
						ClickedPeek: ({ item }) =>
							layout.index.has(item)
								? $.evolve({
										peek: item,
										focus: { item, key: model.focus?.item === item ? model.focus.key : TITLE },
									})
								: $.model,
						HoveredRow: ({ item }) =>
							card && model.peek !== null && model.peek !== item && layout.index.has(item)
								? $.evolve({ peek: item })
								: $.model,
						ClosedPeek: () => {
							if (model.peek === null) {
								return $.model
							}
							const back =
								model.focus?.item === model.peek ? model.focus : { item: model.peek, key: TITLE }
							const row = layout.at.get(back.item)
							return row === undefined
								? $.evolve({ peek: null })
								: moveTo(row, layout.cells.includes(back.key) ? back.key : TITLE).evolve({
										peek: null,
									})
						},
						SteppedPeek: ({ by }) => {
							if (model.peek === null) {
								return $.model
							}
							const next = layout.order[(layout.index.get(model.peek) ?? 0) + by]
							if (next === undefined) {
								return $.model
							}
							const key = model.focus?.key ?? TITLE
							const scroll = layout.at.has(next.id)
								? {
										scroll: {
											target: { _tag: "Key" as const, key: rowKey(next.id) },
											align: "nearest" as const,
											id: model.seq,
										},
									}
								: {}
							return $.evolve({
								peek: next.id,
								focus: { item: next.id, key },
								seq: model.seq + 1,
								...scroll,
							})
						},
						OpenedPeekRecord: () =>
							model.peek === null || props.openable !== true
								? $.model
								: $.emit(DataGridEvents.RequestedOpen({ item: model.peek })),
						RefusedEdits: ({ requests }) => {
							const back = keptBack(requests)
							const toasts = refusalToasts(
								requests,
								model.pending,
								props.records,
								props.fields,
								props.outcomes,
								back === undefined ? NONE_IN_EDITOR : new Set([back.request]),
							)
							const remembered = $.evolve({
								toasted: [...model.toasted, ...requests].slice(-50),
								...(back === undefined
									? {}
									: {
											focus: { item: back.item, key: back.key },
											editing: { item: back.item, key: back.key, seen: back.seen },
											shortcut: null,
											targets: [],
											draft: back.draft,
										}),
							})
							const focusBack = HtmlCommand.focus(Editor, silent)
							const [first, ...rest] = toasts
							if (first === undefined) {
								return back === undefined ? remembered : remembered.run(focusBack)
							}
							let step = remembered.send(ToastProvider, first)
							for (const toast of rest) {
								step = step.send(ToastProvider, toast)
							}
							return back === undefined ? step : step.run(focusBack)
						},
						MadeRows: ({ key, items, from, note }) => {
							if (from !== undefined) {
								const kept = new Set(items)
								const settled = (stack: ReadonlyArray<ReadonlyArray<Change>>) =>
									stack.flatMap((batch) => {
										if (!batch.some((change) => change.made === from)) {
											return [batch]
										}
										const next = batch.flatMap((change): ReadonlyArray<Change> =>
											change.made !== from
												? [change]
												: kept.has(change.item)
													? [{ ...change, made: key }]
													: [],
										)
										return next.length === 0 ? [] : [next]
									})
								return $.evolve({
									replaying: false,
									history: settled,
									future: settled,
									said: note ?? "",
								})
							}
							return items.length === 0
								? $.model
								: $.evolve({
										// the rows join the paste's own batch, if the paste put words in rows that were there and
										// nothing was done since; else they are a step of their own, newest
										history: (stack) => {
											const made = items.map((item): Change => ({
												item,
												key: "",
												before: null,
												after: null,
												made: key,
											}))
											const last = stack.at(-1)
											return last !== undefined && last.some((change) => change.pasted === true)
												? [
														...stack.slice(0, -1),
														[
															...last.map(({ pasted: _pasted, ...change }): Change => change),
															...made,
														],
													]
												: [...stack, made].slice(-HISTORY)
										},
										future: [],
									})
						},
						AskedFocus: ({ item }) => {
							// a row not laid out yet is asked for again once it is
							return layout.byId.has(item) ? askFor(item) : $.evolve({ wanted: item })
						},
						ChangedSort: () =>
							$.evolve({
								// The first row starts below the sticky header.
								scroll: {
									target: { _tag: "Index", index: 0, offset: model.coarse ? -45 : -32 },
									id: model.seq,
								},
								seq: model.seq + 1,
							}),
						CheckedWanted: () => {
							const item = model.wanted
							return item === null || !layout.byId.has(item) ? $.model : askFor(item)
						},
						CompletedFocus: ({ found, item, key, retry }) =>
							found || retry >= 3
								? $.model
								: $.run(
										HtmlCommand.waitForPaint(() =>
											DataGridMessage.CompletedWaitForPaint({ item, key, retry: retry + 1 }),
										),
									),
						CompletedWaitForPaint: ({ item, key, retry }) => $.run(focusCell(item, key, retry)),
					})
				},
				// an ask for a row that was not there is kept only until it is: it was answered when it came
				($) =>
					$.model.wanted !== null &&
					layoutOf(withLocale($, withLeftBehind($.props, $.model)), $.model.collapsed).byId.has(
						$.model.wanted,
					)
						? $.evolve({ wanted: null })
						: $.model,
				($) =>
					$.model.dropped._tag === "NothingDropped" || stillDropped($.model)
						? $.model
						: // forgotten, its toast goes too: its Undo would bring nothing back
							$.evolve({ dropped: NOTHING_DROPPED }).send(
								ToastProvider,
								closeToast(droppedToastId($.model.nonce)),
							),
			),
		view: (h, model) => {
			const props = withLeftBehind(h.props, model)
			const layout = layoutOf(withLocale(h, props), model.collapsed)
			// what the grid says under the rows: what it was told, or that the row or column of the open
			// editor went while it was open (said as soon as it goes, not only once Enter is pressed)
			const left = leftBehind(model, h.props)
			const said = model.said !== "" ? model.said : left === undefined ? "" : staysSaid(left)
			const sorts = layout.view.sort
			const columnActions = props.columnActions ?? []
			const range = rangeOf(model, layout)
			const spread = range !== null && !range.single ? range : null
			const rangeRows = new Set(spread?.rows.map((r) => r.id) ?? [])
			const rangeKeys = new Set(spread?.keys ?? [])
			const selectable = props.selectable !== false
			const editorTriggerId = h.id("editor")
			const lockIds = h.id("lock")
			const lockAnchor = `--${lockIds.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`
			const selected = new Set(visibleSelection(model, layout))
			const refused = refusals(model.pending, props.outcomes).filter(
				(r) => !model.dismissed.includes(r.request),
			)
			const focus = effectiveFocus(layout, model.focus)
			const menuField =
				model.editing === null ? undefined : (model.shortcut?.field ?? model.editing.key)
			const editingProperty = menuField === undefined ? undefined : propertyOf(props, menuField)
			const editingItem = model.editing === null ? undefined : layout.byId.get(model.editing.item)
			const menuOpen =
				editingProperty !== undefined &&
				editingItem !== undefined &&
				editingProperty.key !== TITLE &&
				editorOf(editingProperty) === "menu"
			const editingValue =
				editingItem === undefined || editingProperty === undefined
					? null
					: shownValue(model, props, editingItem, editingProperty.key)
			const menuOptions = menuOpen
				? choicesOf(
						editingProperty,
						editingProperty.searched === true || editingProperty.kind === "multiSelect"
							? listOf(editingValue)
							: [],
					)
				: []
			const multi = menuOpen && picksMany(editingProperty)
			const rating = editingProperty?.kind === "rating"
			const isChosen = (choice: string) =>
				Array.isArray(editingValue)
					? editingValue.includes(choice)
					: rating
						? String(typeof editingValue === "number" ? editingValue : 0) === choice
						: editingValue === choice
			const none =
				menuOpen &&
				!multi &&
				!rating &&
				editingProperty.empty !== undefined &&
				!isEmpty(editingValue)
					? [
							{
								value: NONE,
								label:
									editingProperty.empty ??
									t(h, "table.noLabel", { label: editingProperty.label.toLowerCase() }),
							},
						]
					: []
			const offered = menuOptions.map((o) => ({
				value: o.value,
				label: o.label,
				checked: isChosen(o.value),
			}))
			const menuItems: ReadonlyArray<{
				readonly value: string
				readonly label: string
				readonly checked?: boolean
			}> =
				editingProperty?.searched === true
					? // what it holds first, so opening the menu and pressing Enter changes nothing
						[...offered.filter((o) => o.checked), ...offered.filter((o) => !o.checked), ...none]
					: [...none, ...offered]
			const targetCount = model.shortcut?.targets.length ?? 1 + model.targets.length
			// the lead column's width is the theme's (wider on a touch screen); 0 here stands in for it
			const widths = [
				0,
				...layout.columns.map((c) => widthOf(model, c)),
				...(props.addColumn === undefined ? [] : [ADD_WIDTH]),
			]
			const colKeys = [
				":lead",
				...layout.columns.map((c) => c.key),
				...(props.addColumn === undefined ? [] : [":add"]),
			]
			// the title column narrows on a phone, so the table's width is the rest plus the title's
			const title = layout.columns[0]
			const titlePixels = title === undefined ? 0 : widthOf(model, title)
			const tableWidth = `calc(${leadOf(props)} + ${widths.reduce((total, width) => total + width, 0) - titlePixels}px + ${titleWidth(titlePixels)})`
			// a finger needs 44px, whatever height the table asks for (tdTouch draws it before this is known)
			const asked = props.rowHeight ?? (props.density === "comfortable" ? 40 : 32)
			const rowHeight = Math.max(asked, model.coarse ? 44 : 0)
			const allSelected =
				selectable && layout.order.length > 0 && selected.size === layout.order.length
			const peekRecord = model.peek === null ? undefined : layout.byId.get(model.peek)

			const actionBar =
				selectable && selected.size > 0
					? h.div
							.attrs({
								role: "toolbar",
								"aria-label": t(h, "table.labelSelectedRows", { label: props.label }),
								...sx(styles.floatingBar),
							})
							.children(
								h.span.attrs(sx(styles.barCount)).children(
									t(h, "table.sizeSelected", {
										size: formatNumber(selected.size, localeOf(h, props.locale)),
									}),
								),
								// an action for some records only shows while one of them is picked
								...(props.actions ?? [])
									.filter((a) => actionTargets(a, [...selected]).length > 0)
									.map((a) =>
										h.button
											.key(a.id)
											.attrs({
												type: "button",
												...sx(
													...buttonStyle({
														size: "sm",
														tone: a.tone ?? "neutral",
														emphasis: a.tone === "danger" ? "soft" : "outline",
													}),
												),
											})
											.on("click", DataGridMessage.ClickedAction({ action: a.id }))
											.children(a.label),
									),
								h.button
									.attrs({
										type: "button",
										...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })),
									})
									.on("click", DataGridMessage.ClickedClearSelection())
									.children(t(h, "table.clear")),
							)
					: null
			const noticeBar =
				(props.notice !== null && props.notice !== undefined) || refused.length > 0 || said !== ""
					? h.div.attrs(sx(styles.bar)).children(
							said !== "" &&
								h.span.attrs(sx(styles.refusal)).children(
									said,
									// what the grid says of the open editor's row goes with the editor: not dismissed
									model.said !== "" &&
										h.button
											.attrs({
												type: "button",
												"aria-label": t(h, "table.dismiss"),
												...sx(styles.dismiss),
											})
											.on("click", DataGridMessage.ClickedDismissNotice())
											.children("×"),
								),
							h.span
								.attrs({ role: "status", ...sx(liveRegion.quiet, styles.notice) })
								.children(
									props.notice !== null && props.notice !== undefined ? props.notice : null,
								),
							...refused.slice(-3).map((r) => {
								const row = layout.byId.get(r.item)
								return h.span
									.key(r.request)
									.attrs(sx(styles.refusal))
									.children(
										`${row?.prefix ?? row?.title ?? "A row no longer here"} · ${propertyOf(props, r.key)?.label ?? "a column no longer here"}: ${r.message}`,
										h.button
											.attrs({
												type: "button",
												"aria-label": t(h, "table.dismiss"),
												...sx(styles.dismiss),
											})
											.on("click", DataGridMessage.ClickedDismissRefusal({ request: r.request }))
											.children("×"),
									)
							}),
						)
					: null
			const live = h.div
				.attrs({ "aria-live": "polite", ...sx(visuallyHidden) })
				.onMount(
					MeasurePointer({}).pipe(
						Mount.map((coarse) => DataGridMessage.CompletedMeasurePointer({ coarse })),
					),
				)
				.children(said !== "" ? said : (refused.at(-1)?.message ?? ""))

			const headerRow = h.tr.attrs({ role: "row", "aria-rowindex": "1" }).children(
				h.th
					.key(":lead")
					.attrs({
						role: "columnheader",
						"aria-label": t(h, "table.row"),
						...sx(
							styles.th,
							styles.lead,
							props.openable && styles.leadOpenable,
							styles.frozenLead,
							styles.thFrozen,
						),
					})
					.children(
						selectable &&
							h.label.attrs(sx(styles.headHit)).children(
								h.input
									.attrs({
										type: "checkbox",
										tabindex: "-1",
										"aria-label": t(h, "table.selectAllRows"),
										...sx(styles.check),
									})
									.checked(allSelected)
									.on("click", DataGridMessage.ClickedSelectAll()),
							),
					),
				...layout.columns.map((column, i) => {
					const at = sorts.findIndex((s) => s.key === column.key)
					const sorted = sorts[at]?.direction ?? null
					const isFocus = focus.item === HEADER && focus.key === column.key
					const isField = column.key !== TITLE
					const locked = isField ? fieldLocked(column.property) : undefined
					const actions = columnActions.filter((action) => offersOn(action, column.key))
					const hasMenu = actions.length > 0 || props.hideable === true || props.freezable === true
					const header = h.th
						.key(column.key)
						.ref(Header.at(column.key))
						.attrs({
							role: "columnheader",
							scope: "col",
							tabindex: isFocus ? "0" : "-1",
							"aria-sort":
								at !== 0 || sorted === null
									? undefined
									: sorted === "asc"
										? "ascending"
										: "descending",
							"aria-colindex": String(i + 2),
							"aria-keyshortcuts": hasMenu ? "Shift+F10" : undefined,
							title: column.property.description ?? locked,
							...sx(
								styles.th,
								i === 0 && styles.frozenTitle,
								i === 0 && props.openable && styles.frozenTitleOpenable,
								i === 0 && styles.thFrozen,
								i > 0 && column.left !== undefined && styles.frozenField,
								i > 0 && column.left !== undefined && styles.stickAt(column.left),
								i > 0 && column.left !== undefined && styles.thFrozen,
								i === layout.frozen && i > 0 && styles.frozenEdge,
								model.dragging === column.key && styles.thDragging,
								model.landing?.on === column.key &&
									(model.landing.after ? styles.thLandsAfter : styles.thLandsBefore),
								stylex.defaultMarker(),
							),
						})
						.on("focusin", DataGridMessage.FocusedCell({ item: HEADER, key: column.key }))
						.on(
							"keydown",
							(press) => {
								const { key, shift, alt, ctrl, meta } = press
								return hasMenu &&
									!alt &&
									!ctrl &&
									!meta &&
									(key === "ContextMenu" || (shift && key === "F10"))
									? DataGridMessage.ToggledColumnMenu({ key: column.key, open: true })
									: gridKey(stepsOf(model))(press)
							},
							{ preventDefault: true },
						)
						.on("click", ({ shift }) => DataGridMessage.ClickedHeader({ key: column.key, shift }))
					const movableHeader =
						props.movable === true && isField
							? header
									.draggable({ [COLUMN_DRAG]: column.key })
									.on("dragstart", DataGridMessage.StartedColumnDrag({ key: column.key }))
									.on("dragend", DataGridMessage.EndedColumnDrag())
									.dropTarget({ accepts: [COLUMN_DRAG], dropEffect: "move" })
									.on("dragover", ({ x, width }) =>
										DataGridMessage.DraggedColumnOver({ on: column.key, after: x > width / 2 }),
									)
									.on("dragleave", DataGridMessage.LeftColumn({ on: column.key }))
									.on("drop", ({ data, x, width }) =>
										data[COLUMN_DRAG] === undefined
											? undefined
											: DataGridMessage.DroppedColumn({
													key: data[COLUMN_DRAG],
													on: column.key,
													after: x > width / 2,
												}),
									)
							: header
					return movableHeader.children(
						h.span.attrs(sx(styles.thInner)).children(
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.kind) })
								.children(
									isField
										? column.property.ai !== undefined
											? "✦"
											: kindGlyph[column.property.kind]
										: kindGlyph.text,
								),
							h.span
								.attrs(sx(styles.thLabel, numeric(column.property) && styles.thLabelEnd))
								.children(column.property.label),
							locked !== undefined &&
								h.span
									.attrs({
										role: "img",
										"aria-label": t(h, "table.readOnly"),
										title: locked,
										...sx(styles.locked),
									})
									.children(isComputedKind(column.property.kind) ? "" : "🔒︎"),
							isField &&
								isComputedKind(column.property.kind) &&
								column.property.error !== undefined &&
								h.span
									.attrs({
										role: "img",
										"aria-label": t(h, "table.errorError", { error: column.property.error }),
										title: column.property.error,
										...sx(styles.headError),
									})
									.children("!"),
							sorted !== null &&
								h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.sortMark) })
									.children(
										`${sorted === "asc" ? "↑" : "↓"}${sorts.length > 1 ? String(at + 1) : ""}`,
									),
							hasMenu &&
								PopoverTrigger(h, {
									target: h.id("column-menu", column.key),
									style: styles.headerMenu,
								})
									.attrs({
										tabindex: "-1",
										"aria-label": t(h, "table.labelColumnMenu", { label: column.property.label }),
										"aria-haspopup": "dialog",
										"aria-expanded": `${model.columnMenu === column.key}`,
										title: t(h, "table.columnMenuShiftF"),
									})
									// its own (empty) handler keeps the press from sorting the column; the popover still opens
									.on("click", () => undefined)
									.on("keydown", () => undefined)
									.children("▾"),
						),
						hasMenu &&
							Popover(h, {
								id: h.id("column-menu", column.key),
								open: model.columnMenu === column.key,
								onToggle: (open) => DataGridMessage.ToggledColumnMenu({ key: column.key, open }),
								label: t(h, "table.labelColumn", { label: column.property.label }),
								children: [
									...actions.map((a, index) =>
										h.button
											.key(a.id)
											.attrs({
												type: "button",
												autofocus: index === 0 ? "" : undefined,
												...sx(styles.menuAction, a.tone === "danger" && styles.menuDanger),
											})
											.on(
												"click",
												DataGridMessage.ClickedColumnAction({ key: column.key, action: a.id }),
											)
											.children(a.label),
									),
									props.freezable === true &&
										isField &&
										h.button
											.key(":freeze")
											.attrs({
												type: "button",
												autofocus: actions.length === 0 ? "" : undefined,
												...sx(styles.menuAction),
											})
											.on("click", DataGridMessage.ClickedFreezeColumn({ key: column.key }))
											.children(
												layout.frozen === i
													? t(h, "table.unfreezeColumns")
													: t(h, "table.freezeUpToHere"),
											),
									props.hideable === true &&
										isField &&
										h.button
											.key(":hide")
											.attrs({
												type: "button",
												autofocus:
													actions.length === 0 && props.freezable !== true ? "" : undefined,
												...sx(styles.menuAction),
											})
											.on("click", DataGridMessage.ClickedHideColumn({ key: column.key }))
											.children(t(h, "table.hideField")),
								],
								// Let these native buttons handle their keys instead of the grid.
							}).on("keydown", () => undefined),
						props.resizable === true &&
							h.span
								.attrs({
									"aria-hidden": "true",
									...sx(styles.resizer, model.resizing?.key === column.key && styles.resizerActive),
								})
								.on(
									"pointerdown",
									({ x }) => DataGridMessage.PressedResize({ key: column.key, x }),
									{
										capturePointer: true,
										preventDefault: true,
									},
								)
								.on("pointermove", ({ x }) =>
									model.resizing === null ? undefined : DataGridMessage.MovedResize({ x }),
								)
								.on("pointerup", DataGridMessage.ReleasedResize())
								.on("pointercancel", DataGridMessage.ReleasedResize())
								.on("click", () => undefined),
					)
				}),
				props.addColumn !== undefined &&
					h.th
						.key(":add")
						.attrs({
							role: "columnheader",
							"aria-label": props.addColumn,
							...sx(styles.th, styles.addColumn),
						})
						.children(
							props.readOnly === undefined &&
								h.button
									.attrs({
										type: "button",
										title: props.addColumn,
										"aria-label": props.addColumn,
										...sx(styles.addColumnButton),
									})
									.on("click", DataGridMessage.ClickedAddColumn())
									// Keep native button activation out of the grid's cell shortcuts.
									.on("keydown", () => undefined)
									.onMount(RevealAddColumn({ columns: layout.columns.length }))
									.children("+"),
						),
			)

			// under the records, what each column adds up to over the rows the filter lets through
			const counted =
				props.calculate === true ? filterItems(props.records, layout.view.filter, props.fields) : []
			const calcRow =
				props.calculate === true &&
				props.loading !== true &&
				h.tfoot.children(
					h.tr.attrs({ role: "row", "aria-label": t(h, "table.calculations") }).children(
						h.td.key(":lead").attrs({
							role: "gridcell",
							...sx(styles.calcCell, styles.lead, styles.frozenLead, styles.calcFrozen),
						}),
						...layout.columns.map((column, i) => {
							const picked = calculationOf(layout.view.calculations, column.property)
							const result =
								picked === undefined
									? null
									: calculate(picked, column.property, counted, localeOf(h, props.locale))
							const menuId = h.id("calc-menu", column.key)
							const words =
								picked === undefined
									? t(h, "table.calculate")
									: `${calculationLabels[picked].short} ${result ?? "–"}`
							return h.td
								.key(column.key)
								.attrs({
									role: "gridcell",
									...sx(
										styles.calcCell,
										i === 0 && styles.frozenTitle,
										i === 0 && styles.calcFrozen,
										i > 0 && column.left !== undefined && styles.frozenField,
										i > 0 && column.left !== undefined && styles.stickAt(column.left),
										i > 0 && column.left !== undefined && styles.calcFrozen,
									),
								})
								.children(
									props.readOnly === undefined
										? PopoverTrigger(h, {
												target: menuId,
												style:
													picked === undefined
														? [styles.calcButton, styles.calcEmpty]
														: styles.calcButton,
											})
												.attrs({
													"aria-label":
														picked === undefined
															? t(h, "table.calculateLabel", { label: column.property.label })
															: `${column.property.label}: ${words}`,
													"aria-haspopup": "dialog",
													"aria-expanded": `${model.calcMenu === column.key}`,
												})
												.on("keydown", () => undefined)
												.children(words)
										: picked !== undefined && h.span.attrs(sx(styles.calcButton)).children(words),
									props.readOnly === undefined &&
										Popover(h, {
											id: menuId,
											open: model.calcMenu === column.key,
											onToggle: (open) =>
												DataGridMessage.ToggledCalcMenu({ key: column.key, open }),
											placement: "top-start",
											label: t(h, "table.calculateLabel", { label: column.property.label }),
											children: [null, ...calculationsFor(column.property)].map((c, index) =>
												h.button
													.key(c ?? ":none")
													.attrs({
														type: "button",
														autofocus:
															(c ?? undefined) === picked || (index === 0 && picked === undefined)
																? ""
																: undefined,
														"aria-pressed": (c ?? undefined) === picked ? "true" : "false",
														...sx(styles.menuAction),
													})
													.on(
														"click",
														DataGridMessage.PickedCalculation({ key: column.key, calculation: c }),
													)
													.children(
														c === null ? t(h, "table.noCalculation") : calculationLabels[c].menu,
													),
											),
										}).on("keydown", () => undefined),
								)
						}),
						props.addColumn !== undefined &&
							h.td.key(":add").attrs({ role: "gridcell", ...sx(styles.calcCell) }),
					),
				)

			const colgroup = h.colgroup.children(
				// each column's own, by its key as its cells are: a column added takes a new one, and none
				// is handed another's width
				...widths.map((width, i) =>
					h.col
						.key(colKeys[i] ?? String(i))
						.attrs(
							sx(
								styles.width(i === 0 ? leadOf(props) : i === 1 ? titleWidth(width) : `${width}px`),
							),
						),
				),
			)

			if (props.loading === true) {
				return h.div.attrs({ "aria-busy": "true", ...sx(styles.root) }).children(
					h.div.attrs(sx(styles.viewport)).children(
						h.table
							.attrs({
								role: "grid",
								"aria-label": props.label,
								"aria-busy": "true",
								...sx(styles.table),
							})
							.children(
								colgroup,
								h.thead.children(headerRow),
								h.tbody.children(
									...[0, 1, 2, 3, 4, 5].map((r) =>
										h.tr.key(String(r)).children(
											...widths.map((_, c) =>
												h.td
													.key(String(c))
													.attrs(sx(styles.td))
													.children(
														h.div.attrs(
															sx(styles.skeleton, styles.width(`${40 + ((r * 7 + c * 13) % 45)}%`)),
														),
													),
											),
										),
									),
								),
							),
					),
				)
			}

			/** what a cell shows when it isn't being edited */
			const display = (item: Item, property: Property, value: Value) => {
				const state = item.cells?.[property.key]
				if (property.key === TITLE) {
					const nest = layout.nested?.get(item.id)
					return [
						nest !== undefined &&
							nest.depth > 0 &&
							h.span.attrs({
								"aria-hidden": "true",
								...sx(styles.indent(Math.min(5, nest.depth))),
							}),
						nest !== undefined &&
							(nest.children === 0
								? h.span.attrs({ "aria-hidden": "true", ...sx(styles.foldSpace) })
								: h.button
										.key("fold")
										.attrs({
											type: "button",
											tabindex: "-1",
											"aria-label": t(
												h,
												nest.folded ? "table.showSubItems" : "table.hideSubItems",
												{ count: String(nest.children) },
											),
											...sx(styles.fold, nest.folded && styles.foldClosed),
										})
										.on("click", DataGridMessage.ToggledGroup({ group: `r:${item.id}` }))
										.children(FoldGlyph(h))),
						item.prefix !== undefined && h.span.attrs(sx(styles.prefix)).children(item.prefix),
						// a row with no name shows the word for none, dim: it is not the row's text
						String(value ?? "") === ""
							? h.span.attrs(sx(styles.titleText, styles.titleEmpty)).children(property.empty ?? "")
							: h.span.attrs({ dir: "auto", ...sx(styles.titleText) }).children(String(value)),
						item.busy !== undefined && BusyMark(h, item.busy),
					]
				}
				if (
					isComputedKind(property.kind) &&
					property.error === undefined &&
					state?.status === "error"
				) {
					return [
						h.span
							.attrs({
								title: state.note,
								"aria-label": t(h, "table.errorNote", {
									note: state.note ?? t(h, "table.couldnTCompute"),
								}),
								...sx(styles.failed),
							})
							.children(t(h, "table.error")),
					]
				}
				return [ValueView(h, { property, value, locale: localeOf(h, props.locale) })]
			}

			const cellView = (item: Item, column: Column, index: number) => {
				const { key, property } = column
				const shown = shownEdit(model.pending, props.outcomes, item, key)
				const value = shown._tag === "Pending" ? shown.value : readValue(item, key)
				const locked = lockedReason(props, item, key)
				const isFocus = focus.item === item.id && focus.key === key
				const editing = model.editing?.item === item.id && model.editing.key === key
				const state = item.cells?.[key]
				const isTitle = key === TITLE
				const computedError =
					isComputedKind(property.kind) &&
					(property.error !== undefined || state?.status === "error")
				// a reason this one cell can't be edited (the whole grid's says so in the footer)
				const lockNote =
					locked !== undefined &&
					locked !== props.readOnly &&
					!isComputedKind(property.kind) &&
					!editing
						? locked
						: undefined
				const lockId =
					lockNote === undefined
						? undefined
						: `${lockIds}-${index}-${layout.index.get(item.id) ?? 0}`
				// why the words in this cell's open editor are not saved: the board refused them and they were
				// put back, or the field does not take them (`said`, set as Enter was refused)
				const editNote = !editing
					? undefined
					: shown._tag === "Refused"
						? shown.message
						: said !== ""
							? said
							: undefined
				const editNoteId = editNote === undefined ? undefined : `${lockIds}-why`
				const inner = h.span.attrs(sx(styles.cellInner)).children(
					h.span
						.attrs(sx(styles.cellValue, numeric(property) && styles.numberCell))
						.children(...display(item, property, value)),
					CellMarks(h, computedError ? undefined : state),
					state?.action !== undefined &&
						h.button
							.attrs({ type: "button", tabindex: "-1", ...sx(styles.cellButton) })
							.on(
								"click",
								DataGridMessage.ClickedCellAction({ item: item.id, key, action: state.action.id }),
							)
							// Leave native button activation to the browser when the button has focus.
							.on("keydown", () => undefined)
							.children(state.action.label),
				)
				const content = editing
					? h.form
							.attrs(sx(styles.form))
							.on("submit", DataGridMessage.SubmittedDraft())
							.children(
								h.input
									.ref(Editor)
									.attrs({
										// a number is typed as text, so a first "-" or "." survives and no spinner shows
										type: isTitle ? "text" : inputType(property),
										"aria-label": property.label,
										inputmode: property.kind === "number" ? "decimal" : undefined,
										placeholder:
											property.kind === "attachment"
												? t(h, "table.fileUrlsSeparatedBy")
												: undefined,
										// words not saved are here, and the tip under the cell says why
										"aria-invalid": editNote === undefined ? undefined : "true",
										"aria-describedby": editNoteId,
										...sx(styles.input, numeric(property) && styles.inputNumber),
									})
									.value(model.draft)
									.on("input", ({ value: text }) => DataGridMessage.UpdatedDraft({ text }))
									.on(
										"keydown",
										({ key: pressed, shift, ctrl, meta, composing }) =>
											// Enter saves here, not by the form: a browser sends no form from a date field
											pressed === "Enter" && !composing && !shift && !ctrl && !meta
												? DataGridMessage.SubmittedDraft()
												: pressed === "Escape" || pressed === "Tab"
													? DataGridMessage.PressedEditorKey({ key: pressed, shift })
													: // nothing typed yet: Mod+Z undoes the grid's last change, not the field's text
														(ctrl || meta) &&
														  !shift &&
														  pressed.toLowerCase() === "z" &&
														  model.draft === inputText(value)
														? DataGridMessage.PressedEditorUndo()
														: undefined,
										{ preventDefault: true },
									)
									.on("blur", DataGridMessage.BlurredEditor()),
							)
					: property.kind === "checkbox"
						? h.span.attrs(sx(styles.cellInner)).children(
								h.input
									.attrs({
										type: "checkbox",
										tabindex: "-1",
										"aria-label": property.label,
										disabled: locked === undefined ? undefined : "",
										...sx(styles.check),
									})
									.checked(value === true)
									.on("click", DataGridMessage.DoubleClickedCell({ item: item.id, key })),
								CellMarks(h, state),
							)
						: inner
				return (
					h.td
						.key(key)
						.ref(cellRef(item.id, key))
						// the grid's own ask for the row (`focusAsks`) puts focus where the app wants it, an editor or the cell
						.onMount(
							FocusAdded({
								want: index === 0 && props.focusRecord === item.id && props.focusAsks === undefined,
							}),
						)
						.attrs({
							role: isTitle ? "rowheader" : "gridcell",
							tabindex: isFocus && !editing ? "0" : "-1",
							"aria-colindex": String(index + 2),
							"aria-readonly": locked === undefined ? undefined : "true",
							"aria-busy":
								shown._tag === "Pending" || state?.status === "generating" ? "true" : undefined,
							"aria-invalid": shown._tag === "Refused" || computedError ? "true" : undefined,
							"aria-describedby": lockId,
							title:
								shown._tag === "Refused"
									? shown.message
									: computedError
										? (property.error ?? state?.note)
										: ((state?.changed === undefined
												? undefined
												: t(h, "table.changedByChanged", { changed: state.changed })) ??
											state?.note ??
											(state?.setBy === undefined
												? undefined
												: t(h, "table.setByLabel", { label: state.setBy.label }))),
							...sx(
								stylex.defaultMarker(),
								((isFocus && lockNote !== undefined) || editNote !== undefined) &&
									styles.anchor(lockAnchor),
								styles.td,
								isTitle && styles.frozenTitle,
								isTitle && props.openable && styles.frozenTitleOpenable,
								!isTitle && column.left !== undefined && styles.frozenField,
								!isTitle && column.left !== undefined && styles.stickAt(column.left),
								!isTitle && index === layout.frozen && styles.frozenEdge,
								rangeRows.has(item.id) && rangeKeys.has(key) && styles.tdInRange,
								editing && styles.tdEditing,
								shown._tag === "Pending" && styles.tdPending,
								shown._tag === "Refused" && styles.tdRefused,
								state?.changed !== undefined && styles.tdChanged,
								// a locked row (an archived one) is dim to its name; a title edited elsewhere is not
								locked !== undefined &&
									(!isTitle || item.locked !== undefined) &&
									!isComputedKind(property.kind) &&
									styles.tdLocked,
							),
						})
						.on("focusin", DataGridMessage.FocusedCell({ item: item.id, key }))
						.on("pointerdown", ({ shift, button }) =>
							button === 0 ? DataGridMessage.PressedCell({ item: item.id, key, shift }) : undefined,
						)
						.on("pointerenter", () =>
							model.selecting ? DataGridMessage.EnteredCell({ item: item.id, key }) : undefined,
						)
						.on("click", ({ shift }) => DataGridMessage.ClickedCell({ item: item.id, key, shift }))
						.on("dblclick", DataGridMessage.DoubleClickedCell({ item: item.id, key }))
						.children(
							content,
							lockId !== undefined &&
								// the cell's description for a screen reader, and a tip under the cell while it has focus
								h.span
									.attrs({
										id: lockId,
										"aria-hidden": "true",
										...sx(styles.lockTip, isFocus && styles.lockTipAnchor(lockAnchor)),
									})
									.children(lockNote),
							editNote !== undefined &&
								h.span
									.attrs({
										id: editNoteId,
										role: "alert",
										...sx(styles.lockTip, styles.editTip, styles.lockTipAnchor(lockAnchor)),
									})
									.children(editNote),
						)
				)
			}

			const root = h.div
				.attrs({
					"data-uicontext-collection": "",
					...sx(styles.root, model.selecting && styles.stretching),
				})
				.on("pointerup", DataGridMessage.ReleasedPointer())
				.on("pointercancel", DataGridMessage.ReleasedPointer())
				.onMount(RestoreCollectionFocus())
			return root.children(
				actionBar,
				live,
				Menu(h, {
					props: {
						open: menuOpen,
						triggerId: menuOpen ? editorTriggerId : null,
						items: menuItems,
						query: model.query,
						autoHighlight: "always",
						// the grid opens this menu from its own keys and clicks, never from a menu trigger, so
						// the menu can't see how: opened as by keyboard, its first choice is highlighted and
						// Enter, Enter picks it
						openMethod: "keyboard",
						side: "bottom",
						align: "start",
						sideOffset: 0,
					},
					onEmit: only({
						// the open cell is the menu's editor: pressing it again (a double-click's second press)
						// keeps the menu open; Escape, a press outside and a pick shut it
						RequestedClose: ({ reason }) =>
							reason === "trigger-press" ? undefined : DataGridMessage.RequestedCloseEditor(),
						RequestedQuery: ({ query }) => DataGridMessage.RequestedEditorQuery({ query }),
						Picked: ({ value, checked }) => DataGridMessage.PickedEditorOption({ value, checked }),
					}),
					view: (menu) => {
						// options found after the typing have had no key to highlight one: the first that
						// matches is drawn as highlighted, and Enter picks it, as if they had been there
						const found =
							editingProperty?.searched === true &&
							model.query.trim() !== "" &&
							!menuItems.some((mi) => mi.value === menu.highlighted)
								? menuItems.find((mi) => searchMatches(mi.label, model.query))
								: undefined
						const groupView = (
							entry: Extract<Entry, { _tag: "Group" }>,
							element: ReturnType<typeof rowElement>,
						) => {
							const { group } = entry
							const id = groupKey(group.value)
							const option =
								layout.grouped === undefined ? undefined : optionOf(layout.grouped, group.value)
							return element
								.attrs({
									"aria-level": "1",
									"aria-expanded": `${!entry.collapsed}`,
									...sx(styles.groupRow),
								})
								.children(
									h.td
										.ref(cellRef(id, ""))
										.attrs({
											role: "gridcell",
											colspan: String(widths.length),
											tabindex: focus.item === id ? "0" : "-1",
											"aria-label": `${layout.grouped?.label ?? t(h, "table.group")}: ${group.label}, ${countLabel(h, group.items.length, "row", localeOf(h, props.locale))}`,
											...sx(styles.groupCell),
										})
										.on("focusin", DataGridMessage.FocusedCell({ item: id, key: focus.key }))
										.on("click", DataGridMessage.ToggledGroup({ group: group.value }))
										.children(
											h.span.attrs(sx(styles.groupInner)).children(
												h.span.attrs({
													"aria-hidden": "true",
													// drawn, so the row is named by its group alone
													...sx(
														styles.chevron,
														styles.chevronGlyph,
														entry.collapsed && styles.chevronClosed,
													),
												}),
												option?.tone !== undefined
													? Pill(h, option)
													: [
															group.glyph !== undefined && GlyphView(h, group.glyph),
															h.span.children(group.label),
														],
												// a word break before the count; the flex row drops it
												" ",
												h.span.attrs(sx(styles.groupCount)).children(String(group.items.length)),
												props.create !== undefined &&
													props.readOnly === undefined &&
													h.button
														.attrs({
															type: "button",
															tabindex: "-1",
															"aria-label": t(h, "table.createInLabel", {
																create: props.create,
																label: group.label,
															}),
															title: props.create,
															...sx(styles.groupAdd),
														})
														.on("click", DataGridMessage.ClickedCreate({ group: group.value }))
														.children("+"),
											),
										),
								)
						}
						const rowView = (item: Item, element: ReturnType<typeof rowElement>) => {
							const isSelected = selected.has(item.id)
							const index = (layout.numbers.get(item.id) ?? 1) - 1
							const cells = layout.columns.map((column, i) => {
								const editingMenu =
									menuOpen && model.editing?.item === item.id && model.editing.key === column.key
								if (!editingMenu) {
									return cellView(item, column, i)
								}
								const value = shownValue(model, props, item, column.key)
								const anchorsField = column.key === editingProperty.key
								return h.td
									.key(column.key)
									.ref(cellRef(item.id, column.key))
									.attrs({
										role: column.key === TITLE ? "rowheader" : "gridcell",
										tabindex: "-1",
										"aria-colindex": String(i + 2),
										...sx(
											styles.td,
											styles.tdEditing,
											column.key === TITLE && styles.frozenTitle,
											column.key === TITLE && props.openable && styles.frozenTitleOpenable,
											column.key !== TITLE && column.left !== undefined && styles.frozenField,
											column.key !== TITLE &&
												column.left !== undefined &&
												styles.stickAt(column.left),
										),
									})
									.children(
										menu
											// the id goes on the element passed in: Menu reads it there to match `triggerId`
											.trigger({ element: h.button.attr("id", editorTriggerId) })
											.attrs({
												"aria-label":
													targetCount > 1
														? t(h, "table.labelForFormatcount", {
																label: editingProperty.label,
																formatCount: countLabel(
																	h,
																	targetCount,
																	"row",
																	localeOf(h, props.locale),
																),
															})
														: `${editingProperty.label}: ${formatValue(editingProperty, editingValue, localeOf(h, props.locale)) || t(h, "table.empty")}`,
												...sx(styles.trigger),
											})
											.children(
												anchorsField
													? ValueView(h, {
															property: column.property,
															value,
															locale: localeOf(h, props.locale),
														})
													: display(item, column.property, value),
											),
									)
							})
							return element
								.attrs({
									"aria-selected": selectable ? `${isSelected}` : undefined,
									"aria-disabled": item.locked === undefined ? undefined : "true",
									"aria-level":
										layout.nested !== undefined
											? String(
													(layout.grouped === undefined ? 1 : 2) +
														(layout.nested.get(item.id)?.depth ?? 0),
												)
											: layout.grouped === undefined
												? undefined
												: "2",
									"aria-expanded":
										(layout.nested?.get(item.id)?.children ?? 0) > 0
											? `${layout.nested?.get(item.id)?.folded !== true}`
											: undefined,
									...sx(
										stylex.defaultMarker(),
										styles.row,
										rowHeight !== 32 && styles.rowHeight(`${rowHeight}px`),
										isSelected && styles.rowSelected,
										model.peek === item.id && styles.rowPeeked,
									),
								})
								.on("pointerenter", ({ pointerType }) =>
									pointerType === "mouse" && model.peek !== null
										? DataGridMessage.HoveredRow({ item: item.id })
										: undefined,
								)
								.children(
									h.td
										.key(":lead")
										.attrs({
											role: "gridcell",
											...sx(
												styles.td,
												styles.lead,
												props.openable && styles.leadOpenable,
												styles.frozenLead,
												asked === 32 ? styles.tdCoarse : styles.tdTouch,
											),
										})
										// the row number puts focus on the row's first cell; its checkbox selects
										.on("click", DataGridMessage.ClickedRowNumber({ item: item.id }))
										.children(
											h.span.attrs(sx(styles.leadInner)).children(
												(selectable ? h.label : h.span)
													.attrs(sx(styles.slot, selectable && styles.hit))
													.children(
														h.span
															.attrs(sx(styles.slotPart, selectable && styles.rowNumber))
															.children(String(index + 1)),
														selectable &&
															h.input
																.attrs({
																	type: "checkbox",
																	tabindex: "-1",
																	"aria-label": t(h, "table.selectTitle", { title: item.title }),
																	...sx(styles.check, styles.slotPart, styles.revealed),
																})
																.checked(isSelected)
																.on("click", ({ shift }) =>
																	DataGridMessage.ClickedSelect({ item: item.id, shift }),
																),
													),
												h.span.attrs(sx(styles.rowTools)).children(
													h.button
														.attrs({
															type: "button",
															tabindex: "-1",
															"aria-label": t(h, "table.peekAtValue", {
																value: item.title === "" ? t(h, "table.untitled") : item.title,
															}),
															title: t(h, "table.peekSpace"),
															...sx(styles.open, styles.revealed),
														})
														.on("click", DataGridMessage.ClickedPeek({ item: item.id }))
														.children(PeekGlyph(h)),
													props.openable === true &&
														h.button
															.attrs({
																type: "button",
																tabindex: "-1",
																// a row with no name yet is named as the peek beside it names it, not left as "Open "
																"aria-label": t(h, "table.openTitle", {
																	title: item.title === "" ? t(h, "table.untitled") : item.title,
																}),
																title: t(h, "table.open"),
																...sx(styles.open, styles.revealed),
															})
															.on("click", DataGridMessage.ActivatedRow({ item: item.id }))
															.children("⤢"),
												),
											),
										),
									...cells,
								)
						}
						const rowElement = (key: string) => h.tr.key(key)
						const sized = {
							keys: layout.keys,
							itemSize: rowHeight,
							sizes: layout.entries.map((e) => (e._tag === "Group" ? GROUP_HEIGHT : rowHeight)),
							initialCount: 40,
							overscan: 8,
							firstPosition: 2,
							setSize: layout.entries.length + 1,
							measure: false,
						}
						const virtualProps =
							model.scroll === null ? sized : { ...sized, scrollTo: model.scroll }
						return VirtualList(h, {
							// a new grouping starts at the top, not where the old first row went
							key: `rows:${layout.view.groupBy ?? ""}`,
							props: virtualProps,
							view: (virtualList) =>
								virtualList
									.viewport(h.div)
									.attrs(sx(styles.viewport, styles.scrollPad(layout.frozenEdge)))
									.onMount(KeepScrollOnMove())
									.children(
										virtualList
											.table(h.table)
											.attrs({
												role:
													layout.grouped === undefined && layout.nested === undefined
														? "grid"
														: "treegrid",
												"aria-label": props.label,
												"aria-colcount": String(layout.columns.length + 1),
												"aria-multiselectable": selectable ? "true" : undefined,
												"aria-readonly": props.readOnly === undefined ? undefined : "true",
												...sx(styles.table, styles.width(tableWidth)),
											})
											.on("keydown", gridKey(stepsOf(model)), { preventDefault: true })
											.on("paste", ({ text }) => DataGridMessage.PastedText({ text }))
											.children(
												colgroup,
												h.thead.children(headerRow),
												virtualList.list(h.tbody).children(
													...virtualList.items.flatMap((index) => {
														const entry = layout.entries[index]
														const rowKey = layout.keys[index]
														if (entry === undefined || rowKey === undefined) {
															return []
														}
														const element = virtualList.item({
															element: rowElement(rowKey),
															index,
														})
														return entry._tag === "Group"
															? groupView(entry, element)
															: rowView(entry.item, element)
													}),
												),
												calcRow,
											),
										// the caller's own empty state, when it passes `slots.empty`, replaces this one
										layout.order.length === 0 && h.div.attrs(sx(slot.box)).children(h.slots.empty),
										layout.order.length === 0 &&
											h.div.attrs(sx(slot.fallback)).children(
												// held to the part of the grid in view: columns wider than a phone scroll past it
												h.div.attrs(sx(styles.emptyInView)).children(
													EmptyState(
														h,
														props.empty?.hint === undefined
															? {
																	title: props.empty?.title ?? t(h, "table.noRows"),
																	density: "compact",
																}
															: {
																	title: props.empty.title,
																	hint: props.empty.hint,
																	density: "compact",
																},
													),
												),
											),
										// under the rows: the add-row button, a quiet button as elsewhere, and beside it the
										// caller's own `slots.actions` (such as a paste), all in one group
										props.create !== undefined &&
											props.readOnly === undefined &&
											h.div
												.attrs({
													role: "group",
													"aria-label": t(h, "table.addRows"),
													...sx(styles.addRow),
												})
												.children(
													h.button
														.ref(CreateButton)
														.attrs({
															type: "button",
															...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })),
														})
														.on("click", DataGridMessage.ClickedCreate({}))
														// until its row is here, what is typed is that row's name, not a page's shortcut
														.on(
															"keydown",
															({ key, ctrl, meta, alt }) =>
																model.making !== null &&
																!ctrl &&
																!meta &&
																!alt &&
																(key.length === 1 ||
																	key === "Enter" ||
																	key === "Backspace" ||
																	key === "Escape")
																	? DataGridMessage.HeldKey({ key })
																	: undefined,
															{ preventDefault: true },
														)
														.on("blur", DataGridMessage.LeftCreate())
														// the plus is the kit's plus icon, as every "New x" button draws it, and decoration:
														// the name is the label
														.children(
															h.svg
																.attrs({
																	width: "15",
																	height: "15",
																	viewBox: "0 0 24 24",
																	fill: "none",
																	stroke: "currentColor",
																	"stroke-width": "1.65",
																	"stroke-linecap": "round",
																	"stroke-linejoin": "round",
																	"aria-hidden": "true",
																})
																.children(h.path.attr("d", iconPaths.plus)),
															h.span.children(props.create),
														),
													h.slots.actions,
												),
										menu
											.positioner(h.div)
											.attrs(sx(styles.positioner))
											.children(
												menu
													.popup(h.div)
													.attrs(sx(motionStyles.popup, styles.menu))
													.children(
														targetCount > 1 &&
															h.div
																.attrs(sx(styles.menuHead))
																.children(
																	`${editingProperty?.label ?? ""} · ${countLabel(h, targetCount, "row", localeOf(h, props.locale))}`,
																),
														menu
															.input(h.input)
															.attrs({
																placeholder:
																	editingProperty === undefined
																		? ""
																		: editingProperty.kind === "relation"
																			? t(h, "table.searchValue", {
																					value:
																						editingProperty.relation?.target ??
																						editingProperty.label,
																				})
																			: `${editingProperty.label}…`,
																"aria-label":
																	editingProperty === undefined
																		? t(h, "table.filter")
																		: t(h, "table.filterLabel", {
																				label: editingProperty.label.toLowerCase(),
																			}),
																...sx(styles.menuInput),
															})
															.on("keydown", ({ key, composing }) =>
																key === "Enter" && !composing && found !== undefined
																	? DataGridMessage.PickedEditorOption({
																			value: found.value,
																			checked: true,
																		})
																	: undefined,
															),
														menu
															.list(h.div)
															.attrs(sx(styles.menuList))
															.children(
																...menuItems.map((mi) => {
																	const option = menuOptions.find((o) => o.value === mi.value)
																	const body =
																		rating &&
																		mi.value !== NONE &&
																		mi.value !== "0" &&
																		editingProperty !== undefined
																			? [
																					h.span.attrs(sx(styles.menuItemText)).children(
																						ValueView(h, {
																							property: editingProperty,
																							value: Number(mi.value),
																						}),
																					),
																				]
																			: option?.tone !== undefined
																				? [
																						h.span
																							.attrs(sx(styles.menuItemText))
																							.children(Pill(h, option)),
																					]
																				: [
																						option?.glyph !== undefined &&
																							GlyphView(h, option.glyph),
																						editingProperty?.kind === "relation" &&
																							h.span
																								.attrs({
																									"aria-hidden": "true",
																									...sx(styles.menuMark),
																								})
																								.children("↗"),
																						h.span
																							.attrs(sx(styles.menuItemText))
																							.children(mi.label),
																					]
																	return multi
																		? menu
																				.checkboxItem({ element: h.div, value: mi.value })
																				.attrs(sx(styles.menuItem))
																				.children(
																					h.span.attrs(sx(styles.menuCheck)).children(
																						menu
																							.checkboxItemIndicator({
																								element: h.span,
																								value: mi.value,
																								keepMounted: false,
																							})
																							?.children("✓"),
																					),
																					...body,
																				)
																		: menu
																				.item({ element: h.div, value: mi.value })
																				.attrs({
																					"aria-label": mi.label,
																					...sx(
																						styles.menuItem,
																						mi.value === found?.value && styles.menuItemFound,
																					),
																				})
																				.children(
																					...body,
																					mi.checked &&
																						h.span.attrs(sx(styles.menuCheck)).children("✓"),
																				)
																}),
																menu
																	.empty(h.div)
																	?.attrs(sx(styles.menuEmpty))
																	.children(t(h, "table.noMatches")),
															),
													),
											),
									),
						})
					},
				}),
				// under the rows: above them, each message that came or went moved every row, and a click on
				// one landed on the next
				noticeBar,
				h.div.attrs(sx(styles.footer)).children(
					props.total !== undefined && props.total > props.records.length
						? t(h, "table.countOfTotal", {
								count: new Intl.NumberFormat(localeOf(h, props.locale)).format(layout.order.length),
								total: countLabel(h, props.total, "row", localeOf(h, props.locale)),
							})
						: countLabel(h, layout.order.length, "row", localeOf(h, props.locale)),
					layout.order.length < props.records.length &&
						h.span.children(
							t(h, "table.formatFilteredOut", {
								format: new Intl.NumberFormat(localeOf(h, props.locale)).format(
									props.records.length - layout.order.length,
								),
							}),
						),
					props.readOnly !== undefined && h.span.children(`· ${props.readOnly}`),
					h.span
						.attrs({ ...sx(liveRegion.quiet), "aria-live": "polite" })
						.children(spread !== null ? rangeSummary(spread, withLocale(h, props), model) : null),
					props.readOnly === undefined &&
						(model.history.length > 0 || model.future.length > 0) &&
						h.span.attrs(sx(styles.footerTools)).children(
							h.button
								.attrs({
									type: "button",
									disabled: model.history.length === 0 ? "" : undefined,
									"aria-keyshortcuts": "Control+Z Meta+Z",
									title: t(h, "table.undoModZ"),
									...sx(styles.footerButton),
								})
								.on("click", DataGridMessage.ClickedUndo())
								.children(t(h, "table.undo")),
							h.button
								.attrs({
									type: "button",
									disabled: model.future.length === 0 ? "" : undefined,
									"aria-keyshortcuts": "Control+Shift+Z Meta+Shift+Z",
									title: t(h, "table.redoModShiftZ"),
									...sx(styles.footerButton),
								})
								.on("click", DataGridMessage.ClickedRedo())
								.children(t(h, "table.redo")),
						),
				),
				Peek(h, {
					record: peekRecord,
					fields: visibleFields(props.fields, layout.view),
					shown: (record, key) => shownValue(model, props, record, key),
					...(peekRecord === undefined
						? {}
						: {
								position: {
									index: layout.index.get(peekRecord.id) ?? 0,
									count: layout.order.length,
								},
							}),
					locale: localeOf(h, props.locale),
					onClose: DataGridMessage.ClosedPeek(),
					...(props.openable === true ? { onOpen: DataGridMessage.OpenedPeekRecord() } : {}),
					onStep: (by) => DataGridMessage.SteppedPeek({ by }),
					variant: props.peek ?? "card",
				}),
			)
		},
	})
	.pipe(Component.provide(browserClipboardLayer))

/** An eye, for a row's Peek button. */
const FoldGlyph = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			width: "12",
			height: "12",
			"aria-hidden": "true",
			...sx(styles.foldGlyph),
		})
		.children(h.path.attrs({ d: "M4 6l4 4 4-4" }))

const PeekGlyph = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			width: "14",
			height: "14",
			"aria-hidden": "true",
			...sx(styles.peekGlyph),
		})
		.children(
			h.path.attrs({
				d: "M1.75 8s2.25-4.25 6.25-4.25S14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8Z",
			}),
			h.circle.attrs({ cx: "8", cy: "8", r: "1.9" }),
		)

// ---------------------------------------------------------------------------
// Earlier names, kept so code written against them still builds. `Table` now names the plain
// read-only table in Table.ts, so the grid itself has no alias.
// ---------------------------------------------------------------------------

/** @deprecated Renamed `DataGridProps`. */
export const TableProps = DataGridProps
/** @deprecated Renamed `DataGridProps`. */
export type TableProps = DataGridProps
/** @deprecated Renamed `DataGridModel`. */
export const TableModel = DataGridModel
/** @deprecated Renamed `DataGridModel`. */
export type TableModel = DataGridModel
/** @deprecated Renamed `DataGridMessage`. */
export const TableMessage = DataGridMessage
/** @deprecated Renamed `DataGridMessage`. */
export type TableMessage = DataGridMessage
/** @deprecated Renamed `DataGridEvents`. */
export const TableEvents = DataGridEvents
/** @deprecated Renamed `DataGridEvents`. */
export type TableEvents = DataGridEvents
