import {
	CELL_TEXT,
	Cells,
	CHECKED,
	choicesCell,
	choicesIn,
	isLinkedKind,
	linkedCell,
} from "@kira/board/DataTables"
import type { CellValue, DataRow, DataTable, FieldKind, TableField } from "@kira/board/DataTables"
import { titleFieldOf } from "@kira/board/TableViews"
import { Schema } from "effect"
import { rowHref } from "../routes.ts"
import { linkRead, linkWord } from "../TableLinks.ts"
import type { Outcome } from "../ui/uicontext/components/domain/Outcome.ts"
import type {
	Item,
	Property,
	PropertyKind,
	PropertyOption,
	Value,
} from "../ui/uicontext/components/domain/Record.ts"
import { TITLE } from "../ui/uicontext/components/domain/RecordQuery.ts"
import { choiceOptions } from "./Choices.ts"

// A table's cells as the grid takes them and sends them back: what each shows, what a change of one
// writes, and what is said when it is not kept. The table's own page and a table in a doc read this.

/** What a cell says when someone else's write to it landed first. */
export const OVERTAKEN =
	"Someone changed this cell just now. It shows theirs: write yours again to replace it."

/**
 * The same, with the words that were not kept: the cell shows the other person's, the editor is
 * shut, and what this person typed would otherwise be nowhere for them to read or type again.
 */
export const overtaken = (yours: CellValue): string =>
	yours === null ? OVERTAKEN : `${OVERTAKEN} Yours was: ${String(yours)}`

/** Said of words longer than a cell holds: they are not sent, and stay in the cell's editor. */
export const TOO_LONG = `A cell holds at most ${CELL_TEXT.toLocaleString("en")} characters. Yours are still in it, not saved.`

/** Said of pasted rows with a cell longer than a cell holds: those rows are not made. */
export const ROWS_TOO_LONG = `A cell holds at most ${CELL_TEXT.toLocaleString("en")} characters. Rows with longer ones were not made.`

/**
 * Why a cell's write was not kept, with the words written: they go back in the cell's editor
 * when it is free, and are said here too, for when another cell's editor is open by then.
 */
export const notKept = (reason: string, yours: CellValue): string =>
	yours === null ? reason : `${reason} Yours was: ${String(yours)}`

/** Said when Escape throws away words typed in a cell, with Undo to bring them back (Mod+Z does too). */
export const DROPPED_TYPING = {
	title: "Dropped what you typed.",
	undo: "Undo",
}

/** A cell as the grid shows it. */
export const shown = (value: CellValue | undefined): Value =>
	value === undefined || value === null
		? null
		: typeof value === "object"
			? `${value.type} ${value.id}`
			: value

/**
 * What a write says the cell held, which the board checks before it takes the write. It is what
 * the person saw as they opened the cell (`seen`), not what the page holds as they save: the page
 * re-reads while an editor is open, so by then it has someone else's newer words, and a write
 * guarded by those would replace them without a word to anyone.
 *
 * While the page still holds what was seen, the stored value itself is sent (`held`), as it is
 * kept. Only when the two differ is the seen value sent, and the board then refuses the write.
 *
 * The two are compared as the grid shows them: what was seen is the grid's value, and a stored
 * value is not always that (a link is kept as its type and id, and shown as words). Compared any
 * other way, a link cell nobody else touched would look changed, and every edit of it be refused.
 */
export const wasOf = (held: CellValue, seen: unknown): CellValue =>
	seen === undefined || cellOf(seen) === cellOf(shown(held)) ? held : cellOf(seen)

/** What the grid sent, as a cell: words, a number, a check, or nothing. */
export const cellOf = (value: unknown): CellValue => {
	if (typeof value === "number" && Number.isFinite(value)) {
		return value
	}
	if (typeof value === "string") {
		return value.trim() === "" ? null : value
	}
	if (value === true) {
		return CHECKED
	}
	if (Schema.is(Schema.Array(Schema.String))(value)) {
		return choicesCell(value)
	}
	return null
}

/** A cell's value as its column's property reads it: checked or not, or a list of choices. */
export const valueOf = (value: CellValue | undefined, field: TableField): Value =>
	field.kind === "checkbox"
		? value === CHECKED
		: field.kind === "multi"
			? choicesIn(value)
			: field.kind === "link"
				? typeof value === "object" && value !== null
					? [linkWord(value)]
					: null
				: shown(value)

/**
 * What the grid sent for a column, as its cell: a web address typed with no scheme gets https, and
 * words that are none of the column's kind go as they are, for the board to say what it takes.
 */
const writtenOf = (field: TableField, value: unknown, prefix: string): CellValue => {
	const cell = cellOf(value)
	return typeof cell !== "string"
		? cell
		: field.kind === "link"
			? (linkRead(cell, prefix) ?? cell)
			: isLinkedKind(field.kind)
				? (linkedCell(field.kind, cell) ?? cell)
				: cell
}

/** What a write of this column's cell says it held (see `wasOf`): a link as it is kept. */
const wasWritten = (
	field: TableField,
	held: CellValue,
	before: unknown,
	prefix: string,
): CellValue => {
	const was = wasOf(
		held,
		before === undefined ? undefined : shown(writtenOf(field, before, prefix)),
	)
	return typeof was === "string" ? writtenOf(field, was, prefix) : was
}

/** The kind a table column's values are drawn as: the header's mark and the filter's follow it. */
export const propertyKindOf = (kind: FieldKind): PropertyKind => {
	switch (kind) {
		case "choice":
		case "status":
			return "select"
		case "multi":
			return "multiSelect"
		case "link":
			return "relation"
		case "text":
		case "number":
		case "date":
		case "checkbox":
		case "url":
		case "email":
		case "phone":
		case "person":
			return kind
	}
}

const multiOptions = (field: TableField, rows: ReadonlyArray<DataRow>) => {
	const options: Array<PropertyOption> = choiceOptions(field.choices)
	const known = new Set(options.map(({ value }) => value))
	for (const row of rows) {
		for (const value of choicesIn(row.cells[field.id])) {
			if (!known.has(value)) {
				known.add(value)
				options.push({ value, label: value, offered: false })
			}
		}
	}
	return options
}

export const propertyOf = (
	field: TableField,
	rows: ReadonlyArray<DataRow>,
	people: ReadonlyArray<{ email: string; name: string }>,
	/** what a link column offers, with the names of the records its rows link */
	linksFor: (field: TableField) => ReadonlyArray<PropertyOption>,
): Property => {
	switch (field.kind) {
		case "text":
		case "number":
		case "date":
		case "checkbox":
		case "url":
		case "email":
		case "phone":
			return { key: field.id, label: field.name, kind: field.kind }
		case "choice":
		case "status":
		case "multi":
			return {
				key: field.id,
				label: field.name,
				kind: propertyKindOf(field.kind),
				options: field.kind === "multi" ? multiOptions(field, rows) : choiceOptions(field.choices),
			}
		case "person":
			return {
				key: field.id,
				label: field.name,
				kind: "person",
				options: people.map((each) => ({ value: each.email, label: each.name })),
			}
		case "link":
			return {
				key: field.id,
				label: field.name,
				kind: propertyKindOf(field.kind),
				relation: { target: "issues, docs or rows", multiple: false },
				options: linksFor(field),
				searched: true,
				empty: "No link",
			}
	}
}

export const itemOf = (
	row: DataRow,
	fields: ReadonlyArray<TableField>,
	title: TableField | undefined,
): Item => {
	return {
		id: row.id,
		href: rowHref(row.id),
		title: title === undefined ? "" : String(shown(row.cells[title.id]) ?? ""),
		values: Object.fromEntries(
			fields.map((field) => [field.id, valueOf(row.cells[field.id], field)]),
		),
	}
}

/** What was typed in a cell whose row or column is gone: the cell by its names, the words, and why. */
export const LostCell = Schema.Struct({
	what: Schema.String,
	words: Schema.NullOr(Schema.String),
	reason: Schema.String,
})
export type LostCell = typeof LostCell.Type

/** A cell's change as the grid asks for it, as the board takes it: what it saw there, and what goes. */
export const writeOf = ({
	table,
	row,
	key,
	value,
	before,
	prefix,
}: {
	readonly table: DataTable | undefined
	readonly row: DataRow | undefined
	readonly key: string
	readonly value: unknown
	readonly before: unknown
	readonly prefix: string
}):
	| { readonly _tag: "Refused"; readonly reason: string }
	| { readonly _tag: "Gone"; readonly lost: LostCell }
	| {
			readonly _tag: "Write"
			readonly was: Cells
			readonly now: Cells
			/** the words typed, to give back when they are not kept */
			readonly yours: unknown
			/** the cell, by its column's and its row's names */
			readonly what: string
	  } => {
	const field =
		key === TITLE
			? titleFieldOf(table?.fields ?? [])
			: table?.fields.find((each) => each.id === key)
	if (field === undefined || row === undefined) {
		// the words typed are said too: the cell they were for is gone, and they are nowhere else
		const words = cellOf(value)
		return {
			_tag: "Gone",
			lost: {
				what: field === undefined ? "a cell" : `a cell of ${field.name}`,
				words: words === null ? null : String(words),
				reason: field === undefined ? "Its column is gone." : "Its row is gone.",
			},
		}
	}
	const name = row.cells[titleFieldOf(table?.fields ?? [])?.id ?? ""]
	const what = typeof name === "string" && name !== "" ? `${field.name} of “${name}”` : field.name
	const now = { [field.id]: writtenOf(field, value, prefix) }
	// words the board cannot hold are not sent: the write would not leave the page
	return Schema.is(Cells)(now)
		? {
				_tag: "Write",
				was: { [field.id]: wasWritten(field, row.cells[field.id] ?? null, before, prefix) },
				now,
				// a link is its record's id, no words to give back
				yours: field.kind === "link" ? null : value,
				what,
			}
		: { _tag: "Refused", reason: TOO_LONG }
}

/**
 * The cells of a new row, from what a paste put in its columns: each by its field, as it would be
 * written. A column that is no longer there takes nothing; a value too long for a cell is refused.
 */
export const rowCellsOf = ({
	table,
	entries,
	prefix,
}: {
	readonly table: DataTable | undefined
	readonly entries: ReadonlyArray<{ readonly key: string; readonly value: unknown }>
	readonly prefix: string
}): Cells | undefined => {
	const now = Object.fromEntries(
		entries.flatMap(({ key, value }) => {
			const field =
				key === TITLE
					? titleFieldOf(table?.fields ?? [])
					: table?.fields.find((each) => each.id === key)
			return field === undefined ? [] : [[field.id, writtenOf(field, value, prefix)]]
		}),
	)
	return Schema.is(Cells)(now) ? now : undefined
}

/** How many settled edits the grid is told about: enough for those still on screen. */
const OUTCOMES_KEPT = 50

/** What became of the grid's asks, with one more answered or on its way. */
export const settled = (
	outcomes: ReadonlyArray<Outcome>,
	outcome: Outcome,
): ReadonlyArray<Outcome> => [
	...outcomes.filter((each) => each.request !== outcome.request).slice(-OUTCOMES_KEPT),
	outcome,
]
