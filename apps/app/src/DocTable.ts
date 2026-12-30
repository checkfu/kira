import { lookingOf, lookingSource } from "./Looking.ts"
import { lockedWords } from "./ArchivedBanner.ts"
import { GridAttempt, GridReply, GridStep, GridStepReply, UndoGridRows } from "./kira/Tables.ts"
import { passesFilters, rowOrder } from "@kira/board/RowsAsked"
import { titleFieldOf, viewName } from "@kira/board/TableViews"
import type { TableView } from "@kira/board/TableViews"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import {
	AddField,
	AddRow,
	AddRows,
	ArchiveRows,
	Docs,
	EditField,
	Everything,
	failureText,
	GetMe,
	Issues,
	People,
	peopleOf,
	prefixShown,
	Projects,
	readFailed,
	refusedAs,
	RenameTable,
	RereadRows,
	RowsOf,
	TableOf,
	undoLastIn,
	undoToast,
} from "./Kira.ts"
import { isMember } from "./Members.ts"
import { docsNamed, issuesNamed } from "./Naming.ts"
import { AppRoute } from "./routes.ts"
import { linkOptions } from "./TableLinks.ts"
import {
	LostCell,
	cellOf,
	DROPPED_TYPING,
	itemOf,
	notKept,
	overtaken,
	propertyOf,
	ROWS_TOO_LONG,
	rowCellsOf,
	settled,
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
	renameField,
	OpenForm,
	readForm,
	RenamingField,
} from "./table/ColumnForm.ts"
import { arranged, shownView } from "./table/Columns.ts"
import { readingOf, readingWords, readsOn, rowsRead } from "./table/Reading.ts"
import { viewRoute } from "./table/ViewAddress.ts"
import { whenHidden } from "./WhenHidden.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { DataGrid, gridPasteOf, GridRows } from "./ui/uicontext/components/DataGrid.ts"
import { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { TITLE } from "./ui/uicontext/components/domain/RecordQuery.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { closeToast, onToastAction, showToast } from "./ui/uicontext/components/Toast.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A table in a doc, drawn over its block: one of its views as it is now, in the grid the table's own
// page has, its cells written where they are. A board is drawn as its rows. The doc keeps only the
// line that links the table, never a row: what is written here is the table's, and so is its undo.

/** How many rows a doc shows at first, and how many more each Load more brings. */
const TABLE_ROWS_SHOWN = 10
const ROWS_MORE = 20

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		paddingBlock: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		pointerEvents: "auto",
		backgroundColor: color.panel,
		// the grid scrolls sideways inside the block: the doc never does
		minWidth: 0,
		overflow: "hidden",
	},
	head: { display: "flex", alignItems: "center", gap: 4, paddingInlineEnd: 6 },
	heading: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		height: density.navRow,
		paddingInline: 12,
		color: color.fg,
		fontSize: font.base,
		fontWeight: 500,
		minWidth: 0,
	},
	name: {
		// as wide as its words, so what stands beside it stays beside it
		fieldSizing: "content",
		minWidth: 80,
		maxWidth: "100%",
		marginInlineStart: -4,
		paddingInline: 4,
		paddingBlock: 2,
		borderWidth: 0,
		borderRadius: 4,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: "inherit",
		font: "inherit",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	viewName: { color: color.muted, whiteSpace: "nowrap" },
	open: { marginInlineStart: "auto" },
	note: { margin: 0, paddingInline: 12, paddingBlock: 6, color: color.muted, fontSize: font.base },
	// what could not be read, set in as the notes are
	unread: { paddingInline: 12, paddingBlock: 6 },
	foot: { display: "flex", alignItems: "center", gap: 8, paddingInline: 6 },
})

const DocTableMessage = UiSchema.TaggedEnum({
	/** the next page of rows, for a view that answers for the whole table */
	AskedMore: {},
	/** Load more: more of the rows, in place */
	AskedMoreShown: {},
	PickedView: { view: Schema.String },
	/** a cell's editor asks for a change; `before` is what the person saw in it */
	Edited: {
		request: Schema.String,
		item: Schema.String,
		key: Schema.String,
		value: Schema.Unknown,
		before: Schema.optional(Schema.Unknown),
	},
	Settled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** someone else's write to the cell landed first */
	Overtaken: { request: Schema.String, yours: Schema.Unknown },
	/** a cell's row or column went before what was typed in it was kept */
	CellLost: { request: Schema.String, lost: LostCell },
	AskedRow: { title: Schema.optional(Schema.String) },
	/** lines pasted past the last row: each is a new row, its cells by column */
	AskedRows: {
		rows: Schema.Array(Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.Unknown }))),
	},
	MadeRows: GridReply.fields,
	AskedGridUndo: GridStep.fields,
	UndidGridRows: GridStepReply.fields,
	RetryRows: {},
	DiscardRows: {},
	MadeRow: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** the grid's Undo took back a row it added (`archived`), or Redo brought it back */
	AskedArchive: { items: Schema.Array(Schema.String), archived: Schema.Boolean },
	Archived: { reason: Schema.NullOr(Schema.String) },
	AskedLinks: { query: Schema.String },
	OpenedRow: { item: Schema.String },
	/** the undo key on the block's own buttons: the grid has its own, and the doc's is not for here */
	PressedUndo: {},
	/** a table just made has been read: its name takes the caret */
	ReadUnnamed: {},
	/** the table's name as it is typed, and as it is left */
	TypedName: { name: Schema.String },
	LeftName: {},
	/** Enter in the name: it is kept, then on to the first row, or out of the name where there is none */
	EnteredName: { first: Schema.NullOr(Schema.String) },
	EscapedName: {},
	Renamed: { reason: Schema.NullOr(Schema.String) },
	/** "+" after the last column */
	AskedColumn: {},
	/** an item of a column's menu */
	ColumnAction: { key: Schema.String, action: Schema.String },
	TypedColumn: { name: Schema.String },
	PickedKind: { kind: Schema.String },
	/** Enter on the form's kind: it sends nothing */
	PressedEnterOnKind: {},
	TypedChoices: { choices: Schema.String },
	SubmittedColumn: {},
	ClosedColumn: {},
	/** Undo on the toast of a column form let go: it opens again as it was */
	ReopenedColumn: { form: OpenForm },
	ColumnDone: { reason: Schema.NullOr(Schema.String) },
	Undone: { reason: Schema.NullOr(Schema.String), left: Schema.optional(Schema.Int) },
})

const DocTableEvents = UiSchema.TaggedEnum({
	/** another of the table's views is to be shown: its address, for the doc to keep on the line */
	RequestedView: { href: Schema.String },
	/** the name of a table just made has the caret */
	TookCaret: {},
})

/** Why a table's cells take no typing while the doc it is in takes none. */
const DOC_READ_ONLY = "This doc can't be written in now. Open the table as a page to write in it."

/** The longest name a table may have, as the board holds it. */
const TABLE_NAME_MAX = 256

const NameField = Html.ref("DocTable.name", "input")

/**
 * The table's name in the block's head: as the board has it; being typed, over the name it had
 * then; or sent, and shown as typed until the board answers.
 */
const Naming = Schema.Union([
	Schema.TaggedStruct("AsRead", {}),
	Schema.TaggedStruct("Typing", { words: Schema.String, was: Schema.String }),
	Schema.TaggedStruct("Sent", { words: Schema.String }),
])
const AS_READ = { _tag: "AsRead" } as const

const ColumnName = Html.ref("DocTable.columnName", "input")

/** The column form: shut, open, or sent and not answered yet. A sent one sends nothing more. */
const ColumnFormState = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	AddingField,
	RenamingField,
	Schema.TaggedStruct("Sending", { sent: OpenForm }),
])
const SHUT = { _tag: "Shut" } as const

/** Whether a view's first rows can only be known from all of them. */
const answersForAll = (view: TableView) =>
	view.filters.length > 0 || view.sort.length > 0 || view.group !== null

export const DocTable = Html.component({
	name: "DocTable",
	reads: { looking: lookingSource },
	props: Schema.Struct({
		/** the block it is drawn over */
		block: Schema.String,
		/** the line's words: its heading until the table is read */
		label: Schema.String,
		/** the table's own address */
		href: Schema.String,
		table: Schema.String,
		/** the view the line names; null for the table's first */
		view: Schema.NullOr(Schema.String),
		/** nobody writes the doc now: the table is shown as it is, its view said and not chosen */
		readOnly: Schema.Boolean,
		/** it was just made here: its name takes the caret once it is read */
		unnamed: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** how many rows are shown */
		take: Schema.Int,
		/** rows made or written here: shown whatever the view keeps, so none leaves under the writer */
		kept: Schema.Array(Schema.String),
		/** the row just made, which takes the caret */
		focus: Schema.NullOr(Schema.String),
		/** how many times Enter in the name went on to that row */
		focusAsks: Schema.Int,
		/** the row sent to opens its name ready to type: one just made does, one Enter went down to does not */
		focusEdit: Schema.Boolean,
		/** the rows changed by a paste or its undo, for the grid's history */
		retryRows: Schema.NullOr(GridAttempt),
		addingRows: Schema.Boolean,
		madeRows: Schema.optional(GridRows),
		name: Naming,
		column: ColumnFormState,
		outcomes: Schema.Array(Outcome),
		/** what is typed in a link cell's menu; null until one is opened */
		linking: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: DocTableMessage,
	events: DocTableEvents,
	restore: (model) => ({ ...model, addingRows: false }),
	queries: {
		table: { query: TableOf, args: ({ props }) => ({ id: props.table }) },
		rows: { query: RowsOf, args: ({ props }) => ({ table: props.table }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// what a link cell may link to, read once one's menu is opened, as on the table's page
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
		take: TABLE_ROWS_SHOWN,
		kept: [],
		focus: null,
		focusAsks: 0,
		focusEdit: false,
		retryRows: null,
		addingRows: false,
		name: AS_READ,
		column: SHUT,
		outcomes: [],
		linking: null,
		error: null,
	}),
	update: ($, message) => {
		const table = Option.getOrUndefined(stillOpen($.queries.table))
		const rows = Option.getOrUndefined(stillOpen($.queries.rows))
		const keeping = (id: string) => [...$.model.kept.filter((each) => each !== id), id]
		// the name typed goes to the board. Asked again, as the field is left, it is already on its way
		const keepName = () => {
			const naming = $.model.name
			if (naming._tag !== "Typing") {
				return $.evolve({})
			}
			const to = naming.words.trim()
			return to === "" || to === naming.was
				? $.evolve({ name: AS_READ })
				: $.evolve({ name: { _tag: "Sent", words: to }, error: null }).run(
						RenameTable.make({ id: $.props.table, was: naming.was, title: to }).pipe(
							Command.match({
								onSuccess: () => DocTableMessage.Renamed({ reason: null }),
								onFailure: (failure) =>
									DocTableMessage.Renamed({ reason: notKept(failureText(failure), to) }),
							}),
						),
					)
		}
		const columnDone = Command.match({
			onSuccess: () => DocTableMessage.ColumnDone({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				DocTableMessage.ColumnDone({ reason: failureText(failure) }),
		})
		const appendRows = (attempt: typeof GridAttempt.Type) =>
			$.evolve({ addingRows: true, error: null }).run(
				AddRows.make({ table: $.props.table, ...attempt }).pipe(
					Command.map((reply) => DocTableMessage.MadeRows(reply)),
				),
			)
		// no cell is left to hold it: the grid lets its change go, and a toast says the words
		const lostCell = (request: string, lost: LostCell) =>
			$.evolve({ outcomes: settled($.model.outcomes, { _tag: "Accepted", request }) })
				.run(RereadRows.make({ table: $.props.table }))
				.send(ToastProvider, lostCellToast(request, lost))
		return DocTableMessage.match(message, {
			AskedMore: () => $.set($.model).loadMore("rows"),
			AskedMoreShown: () => {
				const take = $.model.take + ROWS_MORE
				const next = $.evolve({ take })
				const more = rows?.more._tag
				return rows !== undefined &&
					rows.items.length < take &&
					(more === "Available" || more === "Failed")
					? next.loadMore("rows")
					: next
			},
			PickedView: ({ view }) =>
				$.evolve({ kept: [] }).emit(
					DocTableEvents.RequestedView({
						href: AppRoute.print(viewRoute($.props.table, table?.views ?? [], view)),
					}),
				),
			Edited: ({ request, item, key, value, before }) => {
				const write = writeOf({
					table,
					row: rows?.items.find((each) => each.id === item),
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
				return $.evolve({
					outcomes: settled($.model.outcomes, { _tag: "Pending", request }),
					kept: keeping(item),
				}).run(
					sendCell({ table: $.props.table, id: item, was, now, yours, what }, (written) => {
						switch (written._tag) {
							case "Kept":
								return DocTableMessage.Settled({ request, reason: null })
							case "NotKept":
								return DocTableMessage.Settled({ request, reason: written.reason })
							case "Overtaken":
								return DocTableMessage.Overtaken({ request, yours })
							case "Gone":
								return DocTableMessage.CellLost({ request, lost: written.lost })
						}
					}),
				)
			},
			Overtaken: ({ request, yours }) =>
				$.evolve({
					outcomes: settled($.model.outcomes, {
						_tag: "Refused",
						request,
						reason: overtaken(cellOf(yours)),
					}),
				}).run(RereadRows.make({ table: $.props.table })),
			CellLost: ({ request, lost }) => lostCell(request, lost),
			Settled: ({ request, reason }) =>
				$.evolve({
					outcomes: settled(
						$.model.outcomes,
						reason === null ? { _tag: "Accepted", request } : { _tag: "Refused", request, reason },
					),
				}),
			AskedRow: ({ title }) => {
				const field = titleFieldOf(table?.fields ?? [])
				return $.evolve({ error: null }).run(
					AddRow.make({
						table: $.props.table,
						cells:
							field === undefined || title === undefined || title.trim() === ""
								? {}
								: { [field.id]: title },
					}).pipe(
						Command.match({
							onSuccess: (id) => DocTableMessage.MadeRow({ id, reason: null }),
							onFailure: (failure) =>
								DocTableMessage.MadeRow({ id: null, reason: failureText(failure) }),
						}),
					),
				)
			},
			AskedRows: ({ rows }) => {
				if (gridPasteOf($.model).state !== "ready") {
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
			MadeRows: ({ key, reason, ids, again }) =>
				$.evolve({
					error: reason,
					addingRows: false,
					retryRows: again,
					...(ids.length === 0 ? {} : { madeRows: { key, items: ids } }),
				}),
			AskedGridUndo: ({ from, items }) =>
				$.run(
					UndoGridRows.make({ table: $.props.table, from, items }).pipe(
						Command.map((reply) => DocTableMessage.UndidGridRows(reply)),
					),
				),
			UndidGridRows: ({ reason, ...madeRows }) => $.evolve({ error: reason, madeRows }),
			// Undo took back a row added here, or Redo brought it back; the rows are read again after it
			AskedArchive: ({ items, archived }) =>
				$.run(
					ArchiveRows.make({ table: $.props.table, ids: items, archived }).pipe(
						Command.match({
							onSuccess: () => DocTableMessage.Archived({ reason: null }),
							onFailure: (failure) => DocTableMessage.Archived({ reason: failureText(failure) }),
						}),
					),
				),
			Archived: ({ reason }) => $.evolve({ error: reason }),
			MadeRow: ({ id, reason }) =>
				$.evolve(
					id === null
						? { error: reason }
						: { focus: id, kept: keeping(id), focusAsks: (n) => n + 1, focusEdit: true },
				),
			AskedLinks: ({ query }) => $.evolve({ linking: query }),
			OpenedRow: ({ item }) =>
				$.run(Router.push(AppRoute, AppRoute.Row({ params: { id: item } })).pipe(Command.asNoop)),
			PressedUndo: () =>
				$.run(
					undoLastIn({ type: "table", id: $.props.table }).pipe(
						Command.map(({ reason, left }) =>
							DocTableMessage.Undone({ reason, ...(left === undefined ? {} : { left }) }),
						),
					),
				),
			ReadUnnamed: () =>
				$.emit(DocTableEvents.TookCaret())
					.run(HtmlCommand.focus(NameField, () => Component.noop))
					.run(HtmlCommand.select(NameField, () => Component.noop)),
			TypedName: ({ name }) => {
				const naming = $.model.name
				return table === undefined
					? $.model
					: $.evolve({
							name: {
								_tag: "Typing",
								words: name,
								was:
									naming._tag === "Typing"
										? naming.was
										: naming._tag === "Sent"
											? naming.words
											: table.title,
							},
						})
			},
			LeftName: keepName,
			EnteredName: ({ first }) =>
				first === null
					? keepName().run(HtmlCommand.blur(NameField, () => Component.noop))
					: keepName().evolve({ focus: first, focusAsks: (n) => n + 1, focusEdit: false }),
			EscapedName: () =>
				$.evolve({ name: AS_READ }).run(HtmlCommand.blur(NameField, () => Component.noop)),
			// a name typed since stays in the field
			Renamed: ({ reason }) =>
				$.evolve({
					name: (naming) => (naming._tag === "Typing" ? naming : AS_READ),
					error: reason,
				}),
			AskedColumn: () =>
				$.evolve({
					column: { _tag: "Adding", name: "", kind: "text", choices: "" },
					error: null,
				})
					// a form let go before is not offered back once a new one is open
					.send(ToastProvider, closeToast(FORM_DROPPED))
					.run(HtmlCommand.focus(ColumnName, () => Component.noop)),
			ColumnAction: ({ key, action }) => {
				const fields = table?.fields ?? []
				const field = key === TITLE ? titleFieldOf(fields) : fields.find((each) => each.id === key)
				if (field === undefined) {
					return $.model
				}
				return action === "rename"
					? $.evolve({
							column: { _tag: "Renaming", field: field.id, was: field.name, name: field.name },
							error: null,
						})
							.send(ToastProvider, closeToast(FORM_DROPPED))
							.run(
								HtmlCommand.focus(ColumnName, () => Component.noop),
								HtmlCommand.select(ColumnName, () => Component.noop),
							)
					: $.evolve({ error: null }).run(
							EditField.make({
								table: $.props.table,
								field: field.id,
								change: { retired: true },
							}).pipe(columnDone),
						)
			},
			TypedColumn: ({ name }) => {
				const form = $.model.column
				return form._tag === "Adding" || form._tag === "Renaming"
					? $.evolve({ column: { ...form, name } })
					: $.model
			},
			PickedKind: ({ kind }) => {
				const form = $.model.column
				return form._tag === "Adding" && Schema.is(AddedKind)(kind)
					? $.evolve({ column: { ...form, kind } })
					: $.model
			},
			PressedEnterOnKind: () => $.model,
			TypedChoices: ({ choices }) => {
				const form = $.model.column
				return form._tag === "Adding" ? $.evolve({ column: { ...form, choices } }) : $.model
			},
			SubmittedColumn: () => {
				const form = $.model.column
				if (form._tag === "Shut" || form._tag === "Sending" || form.name.trim() === "") {
					return $.model
				}
				const sending = $.evolve({ column: { _tag: "Sending", sent: form } })
				return form._tag === "Renaming"
					? sending.run(EditField.make(renameField($.props.table, form)).pipe(columnDone))
					: sending.run(
							AddField.make({ table: $.props.table, field: newFieldOf(form) }).pipe(columnDone),
						)
			},
			ClosedColumn: () => {
				const form = $.model.column
				const shut = $.evolve({ column: SHUT })
				return form._tag === "Shut" || form._tag === "Sending" || !formChanged(form)
					? shut
					: shut.send(ToastProvider, showToast(formDroppedToast($.props.table, form)))
			},
			ReopenedColumn: ({ form }) =>
				$.evolve({ column: form, error: null })
					.send(ToastProvider, closeToast(FORM_DROPPED))
					.run(HtmlCommand.focus(ColumnName, () => Component.noop)),
			// a column refused is still in the form, with why
			ColumnDone: ({ reason }) => {
				const form = $.model.column
				return $.evolve({
					error: reason,
					...(form._tag === "Sending" ? { column: reason === null ? SHUT : form.sent } : {}),
				})
			},
			Undone: ({ reason, left }) =>
				$.evolve({}).send(ToastProvider, showToast(undoToast(reason, left))),
		})
	},
	subscriptions: ($) => {
		const table = Option.getOrUndefined(stillOpen($.queries.table))
		const rows = Option.getOrUndefined(stillOpen($.queries.rows))
		return [
			table !== undefined &&
				rows !== undefined &&
				answersForAll(shownView(table, $.props.view ?? undefined)) &&
				readsOn(rowsRead(rows)) &&
				Subscription.make("read-on", String(rows.pages.length), () =>
					Stream.succeed(DocTableMessage.AskedMore()),
				),
			$.props.unnamed &&
				table !== undefined &&
				rows !== undefined &&
				!$.props.readOnly &&
				Subscription.make("unnamed", "", () => Stream.succeed(DocTableMessage.ReadUnnamed())),
			// a tab closed over a name still being typed leaves it to the board
			$.model.name._tag === "Typing" && whenHidden(DocTableMessage.LeftName()),
			onToastAction(formUndoEvent($.props.table), ([written]) =>
				Option.match(readForm(written), {
					onNone: () => undefined,
					onSome: (form) => DocTableMessage.ReopenedColumn({ form }),
				}),
			),
		]
	},
	view: (h, model) => {
		const table = Option.getOrUndefined(stillOpen(h.queries.table))
		const loaded = Option.getOrUndefined(stillOpen(h.queries.rows))
		const label = table?.title ?? h.props.label
		const view = table === undefined ? undefined : shownView(table, h.props.view ?? undefined)
		// a view other people named is said beside the table's name
		const named =
			h.props.view !== null && view !== undefined && view.name !== ""
				? `${label}: ${view.name}`
				: label
		const looking = lookingOf(h)
		const chooses = !h.props.readOnly && !looking && (table?.views.length ?? 0) > 1
		const writable = table !== undefined && !table.archived && !h.props.readOnly && !looking
		/** `first`: the row Enter in the name goes on to */
		const head = (first: string | null) =>
			h.div.attrs(sx(styles.head)).children(
				h.span.attrs(sx(styles.heading)).children(
					FrameIcon(h, "grid", 14),
					writable
						? h.input
								.ref(NameField)
								.attrs({
									"aria-label": "Table name",
									autocomplete: "off",
									maxlength: String(TABLE_NAME_MAX),
									...sx(styles.name),
								})
								.value(model.name._tag === "AsRead" ? table.title : model.name.words)
								.on("input", ({ value }) => DocTableMessage.TypedName({ name: value }))
								.on("change", DocTableMessage.LeftName())
								.on(
									"keydown",
									({ key, composing }) =>
										composing
											? undefined
											: key === "Enter"
												? DocTableMessage.EnteredName({ first })
												: key === "Escape"
													? DocTableMessage.EscapedName()
													: undefined,
									{ preventDefault: true },
								)
						: chooses
							? label
							: named,
					writable &&
						!chooses &&
						named !== label &&
						view !== undefined &&
						h.span.attrs(sx(styles.viewName)).children(view.name),
				),
				chooses &&
					view !== undefined &&
					Menu(h, {
						key: "view",
						props: {
							label: viewName(view, table?.views ?? []),
							names: `View of ${label}`,
							title: "View",
							emphasis: "ghost",
							quiet: true,
							size: "sm",
							closeOnPick: true,
							entries: [
								{
									_tag: "Radio",
									group: "view",
									label: "View",
									value: view.id,
									options: (table?.views ?? []).map((each) => ({
										value: each.id,
										label: viewName(each, table?.views ?? []),
									})),
								},
							],
						},
						onEmit: only({
							RequestedPickRadio: ({ value }) => DocTableMessage.PickedView({ view: value }),
						}),
					}),
				ButtonLink(h, h.props.href, { size: "sm", emphasis: "ghost", style: styles.open })
					.attrs({ "aria-label": `Open ${label} as page` })
					.children("Open as page"),
			)
		const block = h.section
			.attrs({ "data-database-for": h.props.block, "aria-label": named, ...sx(styles.root) })
			.on(
				"keydown",
				HtmlKeyboard.shortcuts([
					{ key: "z", mod: true, shift: false, message: DocTableMessage.PressedUndo() },
				]),
				{ preventDefault: true },
			)
		if (refusedAs(h.queries.table, "NotFound")) {
			return block.children(head(null), h.p.attrs(sx(styles.note)).children("This table is gone."))
		}
		if (readFailed(h.queries.table) || readFailed(h.queries.rows)) {
			return block.children(
				head(null),
				InlineNotice(h, {
					tone: "danger",
					style: styles.unread,
					text: "This table could not be read.",
				}),
			)
		}
		if (table === undefined || view === undefined || loaded === undefined) {
			return block.children(head(null))
		}
		const closed =
			lockedWords(h, "table", table.archived) ?? (h.props.readOnly ? DOC_READ_ONLY : undefined)
		const title = titleFieldOf(table.fields)
		const columns = table.fields.filter((field) => !field.retired && field !== title)
		const people = peopleOf(h.queries.people)
		const names = new Map(people.map((person) => [person.email, person.name]))
		const prefix = prefixShown(h.queries.me)
		const passes = passesFilters(table.fields, view.filters)
		const left = loaded.items.filter((row) => model.kept.includes(row.id) || passes(row.cells))
		const called = { person: (email: string) => names.get(email) ?? email, prefix }
		const inOrder =
			view.sort.length === 0 ? left : left.toSorted(rowOrder(table.fields, view.sort, called))
		const shown = inOrder.filter((row, at) => at < model.take || model.kept.includes(row.id))
		// a view that answers for the whole table says how far it has read until it has read it all
		const reading = answersForAll(view) ? readingOf([rowsRead(loaded)]) : null
		const unread =
			reading === null || reading._tag === "Whole"
				? null
				: readingWords(reading, view.filters.length === 0 ? null : left.length)
		const more = (view.filters.length === 0 ? table.rows : left.length) - shown.length
		const form = model.column._tag === "Sending" ? model.column.sent : model.column
		return block.children(
			head(shown[0]?.id ?? null),
			// while the column form is open a refusal is said in the form, which covers this line
			model.retryRows !== null &&
				!model.addingRows &&
				InlineNotice(h, {
					tone: "danger",
					text: "The workspace didn’t confirm the new rows. Retrying won’t add them twice.",
					action: h.span.children(
						Button(h, { size: "sm" })
							.on("click", DocTableMessage.RetryRows())
							.children("Retry paste"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", DocTableMessage.DiscardRows())
							.children("Dismiss"),
					),
				}),
			model.error !== null &&
				form._tag === "Shut" &&
				InlineNotice(h, { tone: "danger", text: model.error }),
			DataGrid(h, {
				key: "grid",
				props: {
					label: named,
					records: shown.map((row) => itemOf(row, columns, title)),
					sorted: true,
					fields: columns.map((field) =>
						propertyOf(field, loaded.items, people.filter(isMember), (each) =>
							linkOptions(
								each,
								loaded.items,
								h.queries,
								Option.getOrUndefined(stillOpen(h.queries.found))?.rows ?? [],
								model.linking,
								prefix,
							),
						),
					),
					view: arranged(view, title),
					title: { label: title?.name ?? "Row", editable: title !== undefined },
					selectable: false,
					create: "New",
					...(writable ? { addColumn: "Add a column", columnActions: COLUMN_ACTIONS } : {}),
					openable: true,
					...(model.focus === null ? {} : { focusRecord: model.focus }),
					focusAsks: model.focusAsks,
					focusEdit: model.focusEdit,
					rowPaste: gridPasteOf(model),
					empty:
						view.filters.length > 0 && loaded.items.length > 0
							? { title: "No rows match this view" }
							: { title: "No rows yet" },
					outcomes: model.outcomes,
					...(closed === undefined ? {} : { readOnly: closed }),
					droppedNotice: DROPPED_TYPING,
				},
				onEmit: only({
					RequestedEdit: ({ request, item, key, value, before }) =>
						DocTableMessage.Edited({ request, item, key, value, before }),
					RequestedRows: ({ rows }) => DocTableMessage.AskedRows({ rows }),
					RequestedCreate: ({ title: typed }) =>
						DocTableMessage.AskedRow(typed === undefined ? {} : { title: typed }),
					RequestedAddColumn: () => DocTableMessage.AskedColumn(),
					RequestedColumnAction: ({ key, action }) => DocTableMessage.ColumnAction({ key, action }),
					RequestedOptions: ({ query }) => DocTableMessage.AskedLinks({ query }),
					RequestedOpen: ({ item }) => DocTableMessage.OpenedRow({ item }),
					RequestedUndoRows: ({ from, items }) => DocTableMessage.AskedGridUndo({ from, items }),
					RequestedArchive: ({ items, archived }) =>
						DocTableMessage.AskedArchive({ items, archived }),
				}),
			}),
			(more > 0 || unread !== null) &&
				h.div
					.attrs(sx(styles.foot))
					.children(
						more > 0 &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", DocTableMessage.AskedMoreShown())
								.children("Load more"),
						h.span
							.attrs({ role: "status", ...sx(styles.note) })
							.children(unread ?? `${more.toLocaleString("en")} more`),
					),
			columnForm(h, {
				form,
				error: model.error,
				name: ColumnName,
				closed: DocTableMessage.ClosedColumn(),
				submitted: DocTableMessage.SubmittedColumn(),
				typedName: (name) => DocTableMessage.TypedColumn({ name }),
				pickedKind: (kind) => DocTableMessage.PickedKind({ kind }),
				pressedEnterOnKind: DocTableMessage.PressedEnterOnKind(),
				typedChoices: (choices) => DocTableMessage.TypedChoices({ choices }),
			}),
		)
	},
})
