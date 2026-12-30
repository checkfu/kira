import { tooLargeForCell } from "./CellText.ts"
import { openDoc } from "./DocOpen.ts"
import { searchFold, termsWithin } from "./SearchTerms.ts"
import { Effect, Schema, SchemaTransformation } from "effect"
import type { Records, RecordType, Row as StoredRow } from "./Records.ts"
import { batchKeys } from "./Imports.ts"
import { lineHolding } from "./DocLine.ts"
import { LabelColor } from "./Labels.ts"
import { ADDED_WITH } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { openProject } from "./ProjectOpen.ts"
import { markOf, touchedSince } from "./RowsMoved.ts"
import { holdsEachWord } from "./SearchOrder.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { personOnly } from "./People.ts"
import {
	changedViews,
	checkChange,
	FieldId,
	FIELDS_A_TABLE,
	ViewEdit,
	viewChangeOf,
	ViewsAnswered,
	partNow,
	partText,
	revertView,
	samePart,
	viewsFor,
	viewsOf,
	ViewsText,
} from "./TableViews.ts"
import { Id, isCalendarDay, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

export { FieldId, FIELDS_A_TABLE }

// Tables: a table is a record with fields, and each of its rows a record whose cells are one
// value per row, checked against the fields when written. A table sits at the top of the
// workspace, where it may name a project, or in a doc. Its fields are kept on it, so adding,
// renaming or retiring one is a line of the table's history, with the schema's version, which
// only grows. A field is retired, never removed while a row holds a value for it, and its kind
// never changes: a different kind is a new field. A row's cells are written a few at a time,
// each as the writer saw it, so two people writing different cells of one row never refuse
// each other; its line holds only the cells written, and undoing it puts back each that still
// stands.

/** The most rows one table has, archived ones counted. */
const ROWS_A_TABLE = 50_000
/** The most characters in a text cell. */
export const CELL_TEXT = 10_000
/** The most cells one write sets. */
const CELLS_A_WRITE = 50
/** The most characters a row's cells take together, as stored. */
const CELLS_A_ROW = 200_000
/** The most rows an import writes in one go. */
export const ROWS_A_BATCH = 1000

/** The most choices a field offers. */
const CHOICES_A_FIELD = 100

/** The kinds every page and every board has known from the start. */
const FirstKind = Schema.Literals(["text", "number", "date", "choice", "status", "person", "link"])
/**
 * The kinds that came after, each kept and sent as a text field that says what it is (`as`), its
 * cells words too: a page open since before a kind came reads its column as text and shows the
 * words, where a kind it can't decode would have cost it the whole table.
 */
const LaterKind = Schema.Literals(["checkbox", "multi", "url", "email", "phone"])
export const FieldKind = Schema.Union([FirstKind, LaterKind])
export type FieldKind = typeof FieldKind.Type
/** Where a status choice stands in open work. */
export const StatusGroup = Schema.Literals(["todo", "doing", "done", "dropped"])

const Name = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(100))
export const Choice = Schema.Struct({
	name: Name,
	group: Schema.optional(StatusGroup),
	/** the colour picked for it; left out, its place gives it one (`choiceColors`) */
	color: Schema.optional(LabelColor),
})
export type Choice = typeof Choice.Type

/** The colours choices take in order, neighbours far apart, gray last. */
const IN_ORDER: ReadonlyArray<LabelColor> = [
	"blue",
	"green",
	"yellow",
	"purple",
	"orange",
	"red",
	"indigo",
	"gray",
]
/** The same for a status's choices in progress: never the gray of to do, nor the green of done. */
const IN_PROGRESS: ReadonlyArray<LabelColor> = ["yellow", "blue", "purple", "orange", "indigo"]

/**
 * The colour of each of a field's choices: the one picked for it, or the one its place gives. A
 * status's follows where it stands in open work, any other its order. So a table made before
 * choices had colours has them, with nothing written.
 */
export const choiceColors = (choices: ReadonlyArray<Choice>): ReadonlyArray<LabelColor> => {
	let doing = 0
	return choices.map(({ group, color }, at) => {
		const ordered = group === "doing" ? IN_PROGRESS : IN_ORDER
		const place = group === "doing" ? doing : at
		doing += group === "doing" ? 1 : 0
		return (
			color ??
			(group === "done"
				? "green"
				: group === "todo" || group === "dropped"
					? "gray"
					: (ordered[place % ordered.length] ?? "gray"))
		)
	})
}

/** What a checked checkbox holds; one that isn't checked holds nothing. */
export const CHECKED = "Yes"

/** The choices a cell of several holds, in the order they were picked: kept a line each. */
export const choicesIn = (value: CellValue | undefined): ReadonlyArray<string> =>
	typeof value === "string" ? value.split("\n").filter((name) => name !== "") : []
/** Several choices as their cell keeps them; nothing for none. */
export const choicesCell = (names: ReadonlyArray<string>): string | null =>
	names.length === 0 ? null : [...new Set(names)].join("\n")
/** A web address as its cell keeps it, https when its writer names no scheme; undefined for what is none. */
const webAddress = (text: string): string | undefined => {
	const whole = /^https?:\/\//iu.test(text) ? text : `https://${text}`
	const url = URL.canParse(whole) ? new URL(whole) : undefined
	// only a page opens from a cell: never a script, and not a word that only parses as a host
	return url !== undefined &&
		!/\s/u.test(text) &&
		(url.hostname.includes(".") || url.hostname === "localhost") &&
		url.username === ""
		? whole
		: undefined
}
const EMAIL = /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/u
const PHONE = /^\+?[\d\s().-]{5,}$/u

/** The kinds that open something: a page, a new message, a call. */
const LINKED_KINDS = ["url", "email", "phone"] as const
type LinkedKind = (typeof LINKED_KINDS)[number]
export const isLinkedKind = (kind: FieldKind | undefined): kind is LinkedKind =>
	LINKED_KINDS.some((each) => each === kind)

/** Words typed or pasted for such a cell, as it keeps them; undefined when they are none of its kind. */
export const linkedCell = (kind: LinkedKind, text: string): string | undefined => {
	const words = text.trim()
	return kind === "url"
		? webAddress(words)
		: (kind === "email" ? EMAIL : PHONE).test(words)
			? words
			: undefined
}

/** Where such a cell leads. */
export const linkedHref = (kind: LinkedKind, value: string): string =>
	kind === "url"
		? value
		: kind === "email"
			? `mailto:${value}`
			: `tel:${value.replaceAll(/[^\d+]/gu, "")}`

/** What each takes, for a refusal and for a paste. */
const LINKED_TAKES: Readonly<Record<LinkedKind, string>> = {
	url: "a web address, like https://example.com",
	email: "an email address",
	phone: "a phone number",
}

/** A cell's words on one line: several choices with commas between. */
export const cellSaid = (value: string | number, kind: FieldKind | undefined): string =>
	kind === "multi" ? choicesIn(String(value)).join(", ") : String(value)

const FieldParts = {
	id: FieldId,
	name: Name,
	choices: Schema.Array(Choice).check(Schema.isMaxLength(CHOICES_A_FIELD)),
	retired: Schema.Boolean,
}
/** A field as it is stored and sent: see `LaterKind`. */
const KeptField = Schema.Struct({
	id: FieldParts.id,
	name: FieldParts.name,
	kind: FirstKind,
	choices: FieldParts.choices,
	retired: FieldParts.retired,
	/** a later kind, or one later still that this code doesn't know: read as the text it is */
	as: Schema.optionalKey(Schema.String),
})
const isFirst = Schema.is(FirstKind)
const isLater = Schema.is(LaterKind)
export const TableField = KeptField.pipe(
	Schema.decodeTo(
		Schema.Struct({ ...FieldParts, kind: FieldKind }),
		SchemaTransformation.transform({
			decode: ({ as, ...field }) => ({ ...field, kind: isLater(as) ? as : field.kind }),
			encode: ({ id, name, kind, choices, retired }) =>
				isFirst(kind)
					? { id, name, kind, choices, retired }
					: { id, name, kind: "text" as const, choices, retired, as: kind },
		}),
	),
)
export type TableField = typeof TableField.Type

/** What a link cell points at: a record, by its type and id. Read later, gone means gone. */
const LinkType = Schema.Literals(["issue", "project", "doc", "row", "table"])
export const Link = Schema.Struct({ type: LinkType, id: Id })

type Link = typeof Link.Type

/**
 * What a row's links point at, as they are called now, read with the row: an issue by its number
 * too, a doc by its kind. Its title is null once the record is gone.
 */
export const LinkPlace = Schema.Struct({
	type: LinkType,
	id: Id,
	title: Schema.NullOr(Schema.String),
	number: Schema.NullOr(Schema.Int),
	kind: Schema.optionalKey(Schema.String),
})
export type LinkPlace = typeof LinkPlace.Type

/** One cell's value: words, a number, a link, or nothing. */
export const CellValue = Schema.Union([
	Schema.String.check(Schema.isMaxLength(CELL_TEXT)),
	Schema.Finite,
	Link,
	Schema.Null,
])
export type CellValue = typeof CellValue.Type
/** Cells by field id. */
export const Cells = Schema.Record(FieldId, CellValue)
export type Cells = typeof Cells.Type

const Fields = Schema.Array(TableField).check(Schema.isMaxLength(FIELDS_A_TABLE))
const readFields = Schema.decodeUnknownOption(Schema.fromJsonString(Fields))
/** A table's fields as their column keeps them. */
const encodeFields = Schema.encodeSync(Schema.fromJsonString(Fields))
/** A table's fields as they are stored. */
const fieldsText = (fields: ReadonlyArray<TableField>): string => {
	if (fields.length > FIELDS_A_TABLE) {
		throw refusal("BadInput", `A table has at most ${FIELDS_A_TABLE} fields.`)
	}
	return encodeFields(fields)
}
/** A history line's fields: stored as their text, written again as JSON. */
const readStored = (text: string): string | null =>
	Schema.decodeOption(Schema.fromJsonString(Schema.String))(text).pipe((read) =>
		read._tag === "Some" ? read.value : null,
	)
const readCells = Schema.decodeUnknownOption(Schema.fromJsonString(Cells))
/** A table's fields as stored. */
const FieldsText = Schema.String.check(
	Schema.makeFilter((text) => readFields(text)._tag === "Some" || "fields as stored"),
)
/** A row's cells as stored. */
const CellsText = Schema.String.check(
	Schema.isMaxLength(CELLS_A_ROW),
	Schema.makeFilter((text) => readCells(text)._tag === "Some" || "cells as stored"),
)

/** A table's fields from its column's text; none when it can't be read. */
export const fieldsOf = (text: unknown): ReadonlyArray<TableField> =>
	typeof text === "string" && readFields(text)._tag === "Some"
		? readFields(text).pipe((read) => (read._tag === "Some" ? read.value : []))
		: []
/** A row's cells from its column's text, or a line of its history's; none when it can't be read. */
export const cellsOf = (text: unknown): Cells =>
	typeof text === "string"
		? readCells(text).pipe((read) => (read._tag === "Some" ? read.value : {}))
		: {}

/** A cell as one comparable text: a link's parts in one order, nothing as null. */
const same = (a: CellValue | undefined, b: CellValue | undefined) => key(a) === key(b)
const key = (value: CellValue | undefined) =>
	value === undefined || value === null || value === ""
		? "null"
		: typeof value === "object"
			? JSON.stringify([value.type, value.id])
			: JSON.stringify(value)

/** Cells as stored: nothing is left out, and a link keeps its two parts. */
const cellsText = (cells: Cells) =>
	JSON.stringify(
		Object.fromEntries(
			Object.entries(cells)
				.filter(([, value]) => value !== null)
				.toSorted(([a], [b]) => a.localeCompare(b))
				.map(([field, value]) => [
					field,
					typeof value === "object" && value !== null ? { type: value.type, id: value.id } : value,
				]),
		),
	)

/** The title a table is made with, before its person names it. */
export const UNTITLED_TABLE = "Untitled table"

export const DataTable = Schema.Struct({
	id: Id,
	title: Title,
	/** null at the top of the workspace, or doc:<id> */
	home: Schema.NullOr(Schema.String),
	project: Schema.NullOr(Id),
	fields: Schema.Array(TableField),
	/** the schema's version: it grows by one with each change of a field */
	schema: Schema.Int,
	/** how it is shown, for everyone: see TableViews.ts */
	views: ViewsAnswered,
	rows: Schema.Int,
	/** archived itself, or put away with the doc it is in */
	archived: Schema.Boolean,
	/** the archived doc it was put away with: its own, or the highest one above it; restoring that brings it back */
	archivedWith: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type DataTable = typeof DataTable.Type

export const DataRow = Schema.Struct({
	id: Id,
	table: Id,
	cells: Cells,
	/** the table's schema when its cells were last written */
	schema: Schema.Int,
	assignee: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
	/** what its links point at; none from a board from before they were named */
	links: Schema.Array(LinkPlace).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type DataRow = typeof DataRow.Type

/** What moved among a table's live rows since a mark: the rows themselves, or that all are to be read. */
export const RowsMoved = Schema.Union([
	Schema.TaggedStruct("Moved", {
		/** the place in history this answer stands at: what the next question names */
		mark: Schema.Int,
		rows: Schema.Array(DataRow),
		/** those archived or deleted */
		gone: Schema.Array(Id),
		/** how many the table has now; null when it is as it was */
		total: Schema.NullOr(Schema.Int),
	}),
	Schema.TaggedStruct("Whole", {}),
])
export type RowsMoved = typeof RowsMoved.Type

/** A row in someone's open work: assigned to them, its status still to do or doing. */
export const RowOpen = Schema.Struct({
	id: Id,
	table: Id,
	tableTitle: Schema.String,
	/** its first text cell, the words a person knows it by; empty when it has none */
	name: Schema.String,
	status: Schema.String,
	group: Schema.Literals(["todo", "doing"]),
})
export type RowOpen = typeof RowOpen.Type

/** A row as its card in a doc shows it. */
export const RowCard = Schema.Struct({
	id: Id,
	/** its first text cell; empty when it has none */
	name: Schema.String,
	tableTitle: Schema.String,
	/** its first status field's choice, if it has one */
	status: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
})
export type RowCard = typeof RowCard.Type

/** A row a search found by its cells: its name, the table it is in, and the cell that matched. */
export const RowFound = Schema.Struct({
	id: Id,
	table: Id,
	/** its first text cell, the words a person knows it by */
	title: Schema.String,
	tableTitle: Schema.String,
	/** the row archived, or its table */
	archived: Schema.Boolean,
	/** the cell that holds the words, by its column, when the name does not hold them all */
	cell: Schema.NullOr(Schema.Struct({ column: Schema.String, line: Schema.String })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
})
export type RowFound = typeof RowFound.Type

/**
 * What a search asks, word by word. Each is looked for as itself with `instr`, never as a LIKE
 * pattern: a deployed board refuses a pattern past 50 bytes, and a % or _ asked is a character.
 */
const wordsOf = (asked: string): ReadonlyArray<string> =>
	termsWithin(
		asked
			.trim()
			.split(/\s+/u)
			.filter((word) => word !== ""),
	)

/** The kinds whose cells keep an id or a yes, not words a person reads there: a search skips them. */
const UNREAD_KINDS: ReadonlyArray<FieldKind> = ["person", "link", "checkbox"]
/** A field's kind as its table keeps it, a later kind by the name it is kept `as`. */
const KIND_KEPT = "COALESCE(json_extract(field.value, '$.as'), json_extract(field.value, '$.kind'))"

/** The most rows one read of cards answers. */
export const ROW_CARDS_A_READ = 50

/** The most rows one person's open work lists. */
const ROWS_OPEN_SHOWN = 200

export const NewTable = Schema.Struct({
	id: Id,
	title: Title,
	/** a doc it sits in; at the top when left out */
	doc: Schema.optional(Id),
	/** only for a table at the top */
	project: Schema.optional(Schema.NullOr(Id)),
})
export type NewTable = typeof NewTable.Type

export const NewField = Schema.Struct({
	id: FieldId,
	name: Name,
	kind: FieldKind,
	choices: Schema.optional(Schema.Array(Choice).check(Schema.isMaxLength(CHOICES_A_FIELD))),
})
export type NewField = typeof NewField.Type

const ChoiceColor = Schema.Struct({ choice: Name, color: LabelColor })

/** A color pick names just one choice. A choice removed since the picker opened stays gone. */
export const coloredField = (
	field: TableField,
	{ choice, color }: typeof ChoiceColor.Type,
): TableField | undefined => {
	if (!field.choices.some((each) => each.name === choice)) {
		return undefined
	}
	const colors = choiceColors(field.choices)
	return {
		...field,
		choices: field.choices.map((each, at) => ({
			...each,
			color: each.name === choice ? color : (colors[at] ?? "gray"),
		})),
	}
}

/** One change to a field: its name, its choices, one color, or whether it is retired. */
export const FieldChange = Schema.Union([
	Schema.Struct({ rename: Name, was: Name }),
	Schema.Struct({ name: Name }),
	Schema.Struct({ choices: Schema.Array(Choice).check(Schema.isMaxLength(CHOICES_A_FIELD)) }),
	ChoiceColor,
	Schema.Struct({ retired: Schema.Boolean }),
])
export type FieldChange = typeof FieldChange.Type

export const NewRow = Schema.Struct({ id: Id, table: Id, cells: Cells })
export type NewRow = typeof NewRow.Type
export const GRID_PASTE_BYTES = 1_048_576
export const PASTE_LIMIT = "Paste up to 1,000 new rows and 1 MiB at once. For more, use Paste rows."
export const GridPaste = Schema.Struct({
	table: Id,
	key: Id,
	rows: Schema.Array(Schema.Struct({ id: Id, cells: Cells })).check(
		Schema.isMinLength(1),
		Schema.isMaxLength(ROWS_A_BATCH),
	),
}).check(
	Schema.makeFilter(
		(paste) =>
			new TextEncoder().encode(JSON.stringify({ paste })).length <= GRID_PASTE_BYTES || PASTE_LIMIT,
	),
)
export type GridPaste = typeof GridPaste.Type
const CreatedRow = Schema.Struct({ table: Id, cells: Cells })
const gridKey = (actor: Actor, key: string) => JSON.stringify(["grid", actor.by, actor.for, key])

export const TableField_ = Schema.Literals(["title", "project", "archived"])
export const RowField = Schema.Literals(["assignee", "archived"])

const TableRow = Schema.Struct({
	id: Id,
	title: Schema.String,
	home: Schema.NullOr(Schema.String),
	project: Schema.NullOr(Schema.String),
	fields: Schema.String,
	schema: Schema.Int,
	views: Schema.NullOr(Schema.String),
	rows: Schema.Int,
	archived: Flag,
	archivedWith: Schema.NullOr(Schema.String),
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
/**
 * The title of the archived doc the table `t` is put away with: the doc it is in, or the highest
 * archived doc above that one; null when none is.
 */
const ARCHIVED_WITH = `(WITH RECURSIVE above(id, level) AS (
		SELECT substr(t.home, 5), 1 WHERE t.home LIKE 'doc:%'
		UNION ALL SELECT substr(d.home, 5), above.level + 1 FROM docs AS d JOIN above ON d.id = above.id
			WHERE d.home LIKE 'doc:%'
	)
	SELECT docs.title FROM above JOIN docs ON docs.id = above.id WHERE docs.archived = 1
	ORDER BY above.level DESC LIMIT 1)`
/** Effective archive flag for row r in table t. Expand archived docs once per statement. */
export const ROW_ARCHIVED = `(r.archived OR t.archived OR (t.home IS NOT NULL AND t.home IN (
	WITH RECURSIVE away(home) AS (
		SELECT 'doc:' || id FROM docs WHERE archived = 1
		UNION SELECT 'doc:' || d.id FROM docs AS d JOIN away ON d.home = away.home
	)
	SELECT home FROM away
)))`

const TABLE_COLUMNS = `t.id, t.title, t.home, t.project, t.fields, t.schema, t.views,
	(SELECT COUNT(*) FROM data_rows WHERE table_id = t.id AND archived = 0) AS rows,
	t.archived, ${ARCHIVED_WITH} AS archivedWith, t.created_by AS createdBy, t.created_at AS createdAt, t.updated_at AS updatedAt`

/** Why a table put away with its doc takes no change: that doc is the one to restore. */
const awayWithDoc = (table: string, doc: string) =>
	refusal(
		"Archived",
		`${table} came with the archived doc ${doc}: restore that one to bring it back.`,
	)

/** A table's title and the archived doc it is put away with, when it is. */
const awayOf = (
	sql: Sql,
	table: unknown,
): { readonly title: string; readonly doc: string } | undefined =>
	rows(
		sql,
		Schema.Struct({ title: Schema.String, doc: Schema.String }),
		`SELECT title, doc FROM (SELECT t.title, ${ARCHIVED_WITH} AS doc FROM data_tables AS t WHERE t.id = ?) WHERE doc IS NOT NULL`,
		String(table),
	)[0]

/** Refused when a table is archived: put away with its doc, said so; otherwise the plain refusal. */
const refuseArchived = (table: DataTable) => {
	if (table.archivedWith !== null) {
		throw awayWithDoc(table.title, table.archivedWith)
	}
	if (table.archived) {
		throw refusal("Archived")
	}
}
const RowRow = Schema.Struct({
	id: Id,
	table: Id,
	cells: Schema.String,
	schema: Schema.Int,
	assignee: Schema.NullOr(Schema.String),
	archived: Flag,
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
const ROW_COLUMNS =
	'id, table_id AS "table", cells, schema, assignee, archived, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt'

const shownTable = (row: typeof TableRow.Type): DataTable => {
	const fields = fieldsOf(row.fields)
	return {
		...row,
		fields,
		views: viewsFor(row.views, fields),
		archived: row.archived === 1 || row.archivedWith !== null,
	}
}
/**
 * A row as read: only the cells of fields its table has, retired ones too, so a reader never
 * meets a cell it can't place. Cells that can't be read at all read as none.
 */
const shownRow = (row: typeof RowRow.Type, fields: ReadonlyArray<TableField>): DataRow => {
	const ids = new Set(fields.map((field) => field.id))
	return {
		...row,
		cells: Object.fromEntries(Object.entries(cellsOf(row.cells)).filter(([id]) => ids.has(id))),
		archived: row.archived === 1,
		links: [],
	}
}

/** Whether a record a link names is here. */
const LINKED: Readonly<Record<typeof LinkType.Type, string>> = {
	issue: "issues",
	project: "projects",
	doc: "docs",
	row: "data_rows",
	table: "data_tables",
}

/** An issue's key, where a link names it by that. */
const KEY = /^[a-z]{1,5}-(\d{1,9})$/iu

/**
 * Cells as they are kept: no words is no value, as a cleared cell is, and each link to an issue by
 * its key ("KIR-12") is one to its id, which never changes.
 */
const keptCells = (sql: Sql, cells: Cells): Cells =>
	Object.fromEntries(
		Object.entries(cells).map(([field, value]): readonly [string, CellValue] => {
			if (value === "") {
				return [field, null]
			}
			const number =
				typeof value === "object" && value?.type === "issue" ? KEY.exec(value.id)?.[1] : undefined
			const [found] =
				number === undefined
					? []
					: rows(
							sql,
							Schema.Struct({ id: Schema.String }),
							"SELECT id FROM issues WHERE number = ?",
							Number(number),
						)
			return [field, found === undefined ? value : { type: "issue", id: found.id }]
		}),
	)

/** Where each kind of record's title is, and what else says where it opens. */
const PLACES: Readonly<Record<Exclude<Link["type"], "row">, string>> = {
	issue: "SELECT id, title, number, NULL AS kind FROM issues",
	project: "SELECT id, title, NULL AS number, NULL AS kind FROM projects",
	doc: "SELECT id, title, NULL AS number, kind FROM docs",
	table: "SELECT id, title, NULL AS number, NULL AS kind FROM data_tables",
}

/** Why a value can't be a field's cell, or undefined when it can. */
const misfit = (
	sql: Sql,
	field: TableField,
	value: CellValue,
	before: CellValue | undefined,
): string | undefined => {
	if (value === null) {
		return undefined
	}
	const wrong = `${field.name} takes ${field.kind === "link" ? "a link" : `a ${field.kind}`}.`
	switch (field.kind) {
		case "text":
			return typeof value === "string" ? undefined : wrong
		case "number":
			if (typeof value !== "number" || !Number.isFinite(value)) {
				return wrong
			}
			return tooLargeForCell(value)
				? `${field.name} is too large to store reliably as a number. Use a text column to keep every digit.`
				: undefined
		case "date":
			return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value) && isCalendarDay(value)
				? undefined
				: `${field.name} takes a date, like 2026-12-31.`
		case "checkbox":
			return value === CHECKED
				? undefined
				: `${field.name} is a checkbox: ${CHECKED} when checked, nothing when not.`
		case "url":
		case "email":
		case "phone":
			return typeof value === "string" && linkedCell(field.kind, value) === value
				? undefined
				: `${field.name} takes ${LINKED_TAKES[field.kind]}.`
		case "choice":
		case "status":
			return typeof value === "string" && field.choices.some((choice) => choice.name === value)
				? undefined
				: `${field.name} takes one of its choices.`
		case "multi": {
			// one it already had stays, though the field no longer offers it
			const held = new Set([...field.choices.map((choice) => choice.name), ...choicesIn(before)])
			const names = choicesIn(value)
			return typeof value === "string" &&
				choicesCell(names) === value &&
				names.every((name) => held.has(name))
				? undefined
				: `${field.name} takes some of its choices, each once, a line each.`
		}
		case "person":
			return typeof value === "string" &&
				any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
				? undefined
				: `${field.name} takes a member.`
		case "link":
			return typeof value === "object" &&
				any(sql, `SELECT 1 FROM ${LINKED[value.type]} WHERE id = ?`, value.id)
				? undefined
				: `${field.name} takes a link to something here.`
	}
}

/**
 * Checks cells about to be written over `before`: each a field of the table, each value of its
 * field's kind. A retired field keeps its value: it can't be written. Only the cells that move
 * are checked, so a link whose record has gone since stays as it is.
 */
const checkCells = (sql: Sql, fields: ReadonlyArray<TableField>, before: Cells, after: Cells) => {
	const byId = new Map(fields.map((field) => [field.id, field]))
	for (const [id, value] of Object.entries(after)) {
		if (same(before[id], value)) {
			continue
		}
		const field = byId.get(id)
		if (field === undefined) {
			throw refusal("BadInput", "There is no field like that in this table.")
		}
		if (field.retired) {
			throw refusal("Archived", `${field.name} is retired: its values stay as they are.`)
		}
		const why = misfit(sql, field, value, before[id])
		if (why !== undefined) {
			throw refusal("BadInput", why)
		}
	}
	for (const id of Object.keys(before)) {
		if (!(id in after) && byId.get(id)?.retired === true) {
			throw refusal(
				"Archived",
				`${byId.get(id)?.name ?? "That field"} is retired: its values stay as they are.`,
			)
		}
	}
}

/** Fields asked for, as a table holds them. */
const asFields = (
	asked: ReadonlyArray<NewField & { readonly retired?: boolean }>,
): ReadonlyArray<TableField> =>
	asked.map((field) => {
		if (!Schema.is(NewField)(field)) {
			throw refusal("BadInput", "A field needs an id, a name of 100 characters at most and a kind.")
		}
		return { ...field, choices: field.choices ?? [], retired: field.retired ?? false }
	})

/**
 * Checks a table's fields as they are about to be: no two with one id or name, a status
 * field's every choice with its group, no field's kind changed, and none gone that a row
 * still holds a value for (only an undo of an add takes one away, while nothing uses it).
 */
const checkFields = (
	sql: Sql,
	table: string,
	before: ReadonlyArray<TableField>,
	after: ReadonlyArray<TableField>,
) => {
	const ids = new Set(after.map((field) => field.id))
	if (ids.size !== after.length) {
		throw refusal("BadInput", "Each field of a table has an id of its own.")
	}
	const live = after.flatMap((field) => (field.retired ? [] : [field.name.toLowerCase()]))
	if (new Set(live).size !== live.length) {
		throw refusal("NameTaken", "Two fields of a table can't share a name.")
	}
	for (const field of after) {
		if (field.kind === "status" && field.choices.some((choice) => choice.group === undefined)) {
			throw refusal(
				"BadInput",
				`Each choice of ${field.name} says where it stands: to do, doing, done or dropped.`,
			)
		}
		if (field.kind === "multi" && field.choices.some((choice) => choice.name.includes("\n"))) {
			throw refusal("BadInput", `A choice of ${field.name} is one line.`)
		}
		if (new Set(field.choices.map((choice) => choice.name)).size !== field.choices.length) {
			throw refusal("BadInput", `Two choices of ${field.name} can't share a name.`)
		}
	}
	for (const field of before) {
		const now = after.find((each) => each.id === field.id)
		if (now !== undefined && now.kind !== field.kind) {
			throw refusal("BadInput", "A field's kind never changes: add a new field instead.")
		}
		if (
			now === undefined &&
			any(
				sql,
				"SELECT 1 FROM data_rows WHERE table_id = ? AND json_extract(cells, '$.' || ?) IS NOT NULL",
				table,
				field.id,
			)
		) {
			throw refusal("BadInput", `${field.name} holds values: retire it instead.`)
		}
	}
}

export const tableType = (sql: Sql): RecordType => ({
	name: "table",
	table: "data_tables",
	fields: { title: Title, project: Schema.NullOr(Id), fields: FieldsText, views: ViewsText },
	check: (field, value, back = false) => {
		if (field === "project" && typeof value === "string") {
			openProject(sql, value, "There is no project like that.", back)
		}
	},
	checkChange: (record, field, to) => {
		if (field === "project" && to !== null && record["home"] !== null) {
			throw refusal("BadInput", "Only a table at the top names a project.")
		}
		if (field === "fields") {
			checkFields(sql, String(record["id"]), fieldsOf(record["fields"]), fieldsOf(to))
		}
	},
	// each change of a field is a new version of the schema, an undo too: it only grows
	follow: (record, field) => {
		if (field === "fields") {
			sql.run("UPDATE data_tables SET schema = schema + 1 WHERE id = ?", record["id"] ?? null)
		}
	},
	// a line of how it is shown holds the one part that moved (TableViews.ts)
	parts: {
		field: "views",
		revert: (record, was, now) => {
			const kept = record["views"]
			return typeof kept === "string" ? revertView(kept, was, now) : undefined
		},
	},
	// put away with its doc, it is as archived as that one, and comes back with it alone
	mayChange: (record) => {
		const away = awayOf(sql, record["id"])
		if (away !== undefined) {
			throw awayWithDoc(away.title, away.doc)
		}
	},
	belongingTo: (typeName, id) =>
		typeName === "doc"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM data_tables WHERE home = ?",
					`doc:${id}`,
				).map((row) => row.id)
			: [],
})

/** Puts a cells line's parts back where they still stand; see `RecordType.parts`. */
const revertCells = (record: StoredRow, was: Value, now: Value) => {
	const current = cellsOf(record["cells"])
	const before = cellsOf(was)
	const after = cellsOf(now)
	const putBack: Record<string, CellValue> = {}
	const leaving: Record<string, CellValue> = {}
	for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
		// one cell moved since: nothing is put back, and the undo says Changed
		if (!same(current[id], after[id])) {
			return undefined
		}
		putBack[id] = before[id] ?? null
		leaving[id] = after[id] ?? null
	}
	return {
		full: cellsText({ ...current, ...putBack }),
		was: JSON.stringify(leaving),
		now: JSON.stringify(putBack),
	}
}

export const rowType = (sql: Sql): RecordType => {
	const fieldsOfTable = (table: unknown) =>
		fieldsOf(
			rows(
				sql,
				Schema.Struct({ fields: Schema.String }),
				"SELECT fields FROM data_tables WHERE id = ?",
				String(table),
			)[0]?.fields,
		)
	return {
		name: "row",
		table: "data_rows",
		fields: { cells: CellsText, assignee: Schema.NullOr(Schema.String) },
		check: (field, value) => {
			if (
				field === "assignee" &&
				typeof value === "string" &&
				!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
			) {
				throw refusal("BadInput", "A row is assigned to a member.")
			}
		},
		checkChange: (record, field, to) => {
			if (field === "cells") {
				checkCells(sql, fieldsOfTable(record["table_id"]), cellsOf(record["cells"]), cellsOf(to))
			}
		},
		// the cells were written against the schema as it is now
		follow: (record, field) => {
			if (field === "cells") {
				sql.run(
					"UPDATE data_rows SET schema = (SELECT schema FROM data_tables WHERE id = ?) WHERE id = ?",
					record["table_id"] ?? null,
					record["id"] ?? null,
				)
			}
		},
		parts: { field: "cells", revert: revertCells },
		// a row of a table put away with its doc is put away with it
		mayChange: (record) => {
			const away = awayOf(sql, record["table_id"])
			if (away !== undefined) {
				throw awayWithDoc(away.title, away.doc)
			}
		},
		belongingTo: (typeName, id) =>
			typeName === "table"
				? rows(
						sql,
						Schema.Struct({ id: Schema.String }),
						"SELECT id FROM data_rows WHERE table_id = ?",
						id,
					).map((row) => row.id)
				: [],
	}
}

export const makeDataTables = (sql: Sql, records: Records) => {
	/** How many rows a table has: its live ones, or its archived ones. */
	const countOf = (table: string, archived: boolean): number =>
		rows(
			sql,
			Schema.Struct({ count: Schema.Int }),
			"SELECT COUNT(*) AS count FROM data_rows WHERE table_id = ? AND archived = ?",
			table,
			archived ? 1 : 0,
		)[0]?.count ?? 0
	const readTable = (id: string): DataTable | undefined => {
		const [row] = rows(
			sql,
			TableRow,
			`SELECT ${TABLE_COLUMNS} FROM data_tables AS t WHERE t.id = ?`,
			id,
		)
		return row === undefined ? undefined : shownTable(row)
	}
	const table = (id: string): DataTable => {
		const found = readTable(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	/** What these cells' links point at, each once, as it is called now. */
	const linksIn = (all: ReadonlyArray<Cells>): ReadonlyArray<LinkPlace> => {
		const ids = new Map<Link["type"], Set<string>>()
		for (const value of all.flatMap((cells) => Object.values(cells))) {
			if (typeof value === "object" && value !== null) {
				ids.set(value.type, (ids.get(value.type) ?? new Set()).add(value.id))
			}
		}
		return [...ids].flatMap(([type, asked]) => {
			const named = JSON.stringify([...asked])
			const found = new Map(
				type === "row"
					? rows(
							sql,
							Schema.Struct({ id: Id, cells: Schema.String, fields: Schema.String }),
							`SELECT r.id, r.cells, t.fields FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id
							WHERE r.id IN (SELECT value FROM json_each(?))`,
							named,
						).map((each) => {
							const field = fieldsOf(each.fields).find((one) => one.kind === "text" && !one.retired)
							const name = field === undefined ? undefined : cellsOf(each.cells)[field.id]
							return [
								each.id,
								{ title: typeof name === "string" ? name : "", number: null, kind: null },
							] as const
						})
					: rows(
							sql,
							Schema.Struct({
								id: Id,
								title: Schema.String,
								number: Schema.NullOr(Schema.Int),
								kind: Schema.NullOr(Schema.String),
							}),
							`${PLACES[type]} WHERE id IN (SELECT value FROM json_each(?))`,
							named,
						).map(({ id, ...place }) => [id, place] as const),
			)
			return [...asked].map((id): LinkPlace => {
				const place = found.get(id)
				return {
					type,
					id,
					title: place?.title ?? null,
					number: place?.number ?? null,
					...(place === undefined || place.kind === null ? {} : { kind: place.kind }),
				}
			})
		})
	}
	/** A table's columns alone, or none when it isn't here: the table itself counts its rows to be read. */
	const columnsOf = (id: string): ReadonlyArray<TableField> | undefined => {
		const [row] = rows(
			sql,
			Schema.Struct({ fields: Schema.String }),
			"SELECT fields FROM data_tables WHERE id = ?",
			id,
		)
		return row === undefined ? undefined : fieldsOf(row.fields)
	}
	/** Rows with what their links point at, each place read once for them all. */
	const withLinks = (shown: ReadonlyArray<DataRow>): ReadonlyArray<DataRow> => {
		const places = new Map(
			linksIn(shown.map((each) => each.cells)).map((place) => [`${place.type} ${place.id}`, place]),
		)
		return shown.map((each) => ({
			...each,
			links: Object.values(each.cells).flatMap((value) =>
				typeof value === "object" && value !== null
					? (places.get(`${value.type} ${value.id}`) ?? [])
					: [],
			),
		}))
	}
	const readRow = (id: string): DataRow | undefined => {
		const [row] = rows(sql, RowRow, `SELECT ${ROW_COLUMNS} FROM data_rows WHERE id = ?`, id)
		if (row === undefined) {
			return undefined
		}
		const shown = shownRow(row, readTable(row.table)?.fields ?? [])
		return { ...shown, links: linksIn([shown.cells]) }
	}
	const row = (id: string): DataRow => {
		const found = readRow(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	/** Changes a table's fields: one line of its history, against the fields as they are now. */
	const setFields = (
		id: string,
		change: (fields: ReadonlyArray<TableField>) => ReadonlyArray<TableField>,
		actor: Actor,
		key: string,
	) =>
		table(
			records.once(key, () => {
				const before = table(id)
				records.edit(
					"table",
					id,
					"fields",
					fieldsText(before.fields),
					fieldsText(change(before.fields)),
					actor,
					key,
				)
				return id
			}),
		)

	const made = {
		get: readTable,
		row: readRow,
		linksIn,

		/**
		 * The tables at the top of the workspace, or of one project, newest first: archived ones left
		 * out, unless `archived` asks for them too, and those in a doc, unless `inDocs` does.
		 */
		list: (project?: string, archived = false, inDocs = false): ReadonlyArray<DataTable> =>
			rows(
				sql,
				TableRow,
				`SELECT ${TABLE_COLUMNS} FROM data_tables AS t
				WHERE ${inDocs ? "TRUE" : "t.home IS NULL"} ${archived ? "" : `AND t.archived = 0 AND ${ARCHIVED_WITH} IS NULL`} ${project === undefined ? "" : "AND t.project = ?"}
				ORDER BY t.created_at DESC, t.id`,
				...(project === undefined ? [] : [project]),
			).map(shownTable),

		/** The tables in a doc. */
		inDoc: (doc: string): ReadonlyArray<DataTable> =>
			rows(
				sql,
				TableRow,
				`SELECT ${TABLE_COLUMNS} FROM data_tables AS t WHERE t.home = ? AND t.archived = 0 ORDER BY t.created_at, t.id`,
				`doc:${doc}`,
			).map(shownTable),

		/** Makes a table, with no fields yet: at the top, where it may name a project, or in a doc. */
		create: (
			made: NewTable,
			actor: Actor,
			key: string,
			/**
			 * The fields it is made with. They are its making's own and no change after it: undone, the
			 * making takes them with it, where a field added later stays while a row holds a value in it.
			 */
			fields: Parameters<typeof asFields>[0] = [],
		): DataTable =>
			table(
				records.once(key, () => {
					if (!Schema.is(NewTable)(made)) {
						throw refusal("BadInput", "A table needs a title of 256 characters at most.")
					}
					const own = asFields(fields)
					checkFields(sql, made.id, [], own)
					if (readTable(made.id) !== undefined) {
						throw refusal("IdTaken")
					}
					if (made.doc !== undefined) {
						openDoc(sql, made.doc, "There is no doc like that to put a table in.")
					}
					const project = made.doc === undefined ? (made.project ?? null) : null
					if (project !== null) {
						openProject(sql, project, "There is no project like that.")
					}
					sql.run(
						`INSERT INTO data_tables (id, title, fields, home, project, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						made.id,
						made.title,
						fieldsText(own),
						made.doc === undefined ? null : `doc:${made.doc}`,
						project,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created(
						"table",
						made.id,
						own.length === 0
							? { title: made.title }
							: { title: made.title, fields: fieldsText(own) },
						actor,
						key,
					)
					return made.id
				}),
			),

		/**
		 * Copies a table into a doc, as `to`: its title, columns and views, and its live rows with
		 * their cells, each row as `<to>-<n>`. What a copy of a doc does with a table in it, so the
		 * copy's rows are its own. Made as any table and row is, the rows' lines sharing one key as
		 * rows added together do (`addedWith`).
		 */
		copy: (from: string, to: string, doc: string, actor: Actor, key: string): void =>
			sql.atomically(() => {
				if (records.ran(key) !== undefined) {
					return
				}
				const source = table(from)
				made.create({ id: to, title: source.title, doc }, actor, key, source.fields)
				const [kept] = rows(
					sql,
					Schema.Struct({ views: Schema.NullOr(Schema.String) }),
					"SELECT views FROM data_tables WHERE id = ?",
					from,
				)
				if (kept !== undefined && kept.views !== null) {
					records.edit("table", to, "views", null, kept.views, actor, `${key}:views`)
				}
				const schema = table(to).schema
				const live = rows(
					sql,
					Schema.Struct({ cells: Schema.String, assignee: Schema.NullOr(Schema.String) }),
					"SELECT cells, assignee FROM data_rows WHERE table_id = ? AND archived = 0 ORDER BY created_at, rowid",
					from,
				)
				for (const [at, { cells, assignee }] of live.entries()) {
					const id = `${to}-${at + 1}`
					sql.run(
						`INSERT INTO data_rows (id, table_id, cells, schema, assignee, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						id,
						to,
						cells,
						schema,
						assignee,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created(
						"row",
						id,
						{ table: to, cells: cellsOf(cells), ...(assignee === null ? {} : { assignee }) },
						actor,
						at === 0 ? `${key}:rows` : `${key}:rows${ADDED_WITH}${at}`,
					)
				}
			}),

		/** Renames a table, names its project, or archives or restores it. */
		edit: (
			id: string,
			field: typeof TableField_.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): DataTable =>
			table(
				records.once(key, () => {
					records.edit("table", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Removes a table its maker opened and left as it was made: at the top (a doc's table is its
		 * doc's), no rows, only the field it was made with, and nothing else in its history, so never
		 * named (a name is a line of history; the title's words are not asked), said nothing about. Archived and erased as one. Anything
		 * done with it keeps it: Changed.
		 */
		discard: (id: string, actor: Actor, key: string): void => {
			personOnly("TableDiscard", actor)
			records.once(key, () => {
				const made = table(id)
				const lines = records.history("table", id)
				const [only] = made.fields
				const untouched =
					!made.archived &&
					made.home === null &&
					made.createdBy === actor.by &&
					made.fields.length <= 1 &&
					(only === undefined || (only.kind === "text" && !only.retired)) &&
					lines.every((line) => line.kind === "person") &&
					lines
						.filter((line) => line.field !== "created")
						.every((line) => line.field === "fields") &&
					lines.filter((line) => line.field === "fields").length <= 1 &&
					!any(sql, "SELECT 1 FROM data_rows WHERE table_id = ?", id) &&
					!any(sql, "SELECT 1 FROM messages WHERE home_type = 'table' AND home = ?", id)
				if (!untouched) {
					throw refusal("Changed", "Something was done with this table, so it is kept.")
				}
				records.edit("table", id, "archived", false, true, actor, `${key}:archived`)
				records.purge("table", id, actor, key)
				return id
			})
		},

		/** Adds a field. Its id is new to the table: one used before, even by a field taken back, is refused. */
		addField: (id: string, field: NewField, actor: Actor, key: string): DataTable => {
			const added = asFields([field])
			// every id the table's fields have had, in any line of its history
			const used = rows(
				sql,
				Schema.Struct({ was: Schema.NullOr(Schema.String), now: Schema.NullOr(Schema.String) }),
				"SELECT was, now FROM changes WHERE type = 'table' AND record = ? AND field = 'fields'",
				id,
			).some((line) =>
				[line.was, line.now].some((text) =>
					fieldsOf(text === null ? null : readStored(text)).some((each) => each.id === field.id),
				),
			)
			return setFields(
				id,
				(fields) => {
					if (used || fields.some((each) => each.id === field.id)) {
						throw refusal("IdTaken", "That field id has been used in this table.")
					}
					return [...fields, ...added]
				},
				actor,
				key,
			)
		},

		/** Changes one part of one of a table's views. */
		changeView: (id: string, edit: ViewEdit, actor: Actor, key: string): DataTable =>
			table(
				records.once(key, () => {
					if (!Schema.is(ViewEdit)(edit)) {
						throw refusal("BadInput", "That isn't a change to how a table is shown.")
					}
					const { fields } = table(id)
					const [kept] = rows(
						sql,
						Schema.Struct({ views: Schema.NullOr(Schema.String) }),
						"SELECT views FROM data_tables WHERE id = ?",
						id,
					)
					const views = viewsOf(kept?.views ?? null)
					if (views === undefined) {
						throw refusal(
							"Unavailable",
							"How this table is shown can't be read, so it was left as it is.",
						)
					}
					const change = viewChangeOf(edit)
					checkChange(views, fields, change)
					const before = partNow(views, change)
					if (
						edit._tag === "Rename" &&
						before?._tag === "Named" &&
						before.name !== edit.was &&
						before.name !== edit.name
					) {
						throw refusal("Changed", "This view changed. Reopen it to review its current name.")
					}
					if (before !== undefined && !samePart(before, change)) {
						records.editParts(
							"table",
							id,
							"views",
							JSON.stringify(changedViews(views, change)),
							partText(before),
							partText(change),
							actor,
							key,
						)
					}
					return id
				}),
			),

		/** Renames a field, changes its choices or a color, or retires or restores it. */
		editField: (
			id: string,
			fieldId: string,
			change: FieldChange,
			actor: Actor,
			key: string,
		): DataTable => {
			if (!Schema.is(FieldChange)(change)) {
				throw refusal("BadInput", "That isn't a change to a field.")
			}
			return setFields(
				id,
				(fields) => {
					if (!fields.some((field) => field.id === fieldId)) {
						throw refusal("NotFound", "There is no field like that in this table.")
					}
					return fields.map((field) => {
						if (field.id !== fieldId) {
							return field
						}
						if ("rename" in change) {
							if (field.retired || (field.name !== change.was && field.name !== change.rename)) {
								throw refusal(
									"Changed",
									"This column changed. Reopen it to review its current name.",
								)
							}
							return { ...field, name: change.rename }
						}
						if (!("choice" in change)) {
							return { ...field, ...change }
						}
						const colored = coloredField(field, change)
						if (colored === undefined) {
							throw refusal("Changed", `${change.choice} is no longer a choice of ${field.name}.`)
						}
						return colored
					})
				},
				actor,
				key,
			)
		},

		/**
		 * How many cells of a table hold something in this field, archived rows' too; or, with names,
		 * how many hold any of those choices.
		 */
		cellsHolding: (id: string, field: string, choices?: ReadonlyArray<string>): number => {
			const held = "json_extract(cells, '$.' || json_quote(?2))"
			return (
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					choices === undefined
						? `SELECT COUNT(*) AS count FROM data_rows WHERE table_id = ?1 AND ${held} IS NOT NULL`
						: // a cell of several keeps a choice to a line
							`SELECT COUNT(*) AS count FROM data_rows WHERE table_id = ?1 AND EXISTS (
								SELECT 1 FROM json_each(?3) AS choice
								WHERE instr(char(10) || ${held} || char(10), char(10) || choice.value || char(10)) > 0)`,
					id,
					field,
					...(choices === undefined ? [] : [JSON.stringify(choices)]),
				)[0]?.count ?? 0
			)
		},

		/** Adds a row to a table, with cells for its live fields. */
		addRow: (made: NewRow, actor: Actor, key: string): DataRow =>
			row(
				records.once(key, () => {
					if (!Schema.is(NewRow)(made)) {
						throw refusal("BadInput", "A row needs an id, its table and its cells.")
					}
					const home = table(made.table)
					refuseArchived(home)
					if (readRow(made.id) !== undefined) {
						throw refusal("IdTaken")
					}
					if (
						(rows(
							sql,
							Schema.Struct({ count: Schema.Int }),
							"SELECT COUNT(*) AS count FROM data_rows WHERE table_id = ?",
							made.table,
						)[0]?.count ?? 0) >= ROWS_A_TABLE
					) {
						throw refusal(
							"BadInput",
							`A table has at most ${ROWS_A_TABLE.toLocaleString("en")} rows.`,
						)
					}
					const given = keptCells(sql, made.cells)
					checkCells(sql, home.fields, {}, given)
					const cells = cellsText(given)
					if (cells.length > CELLS_A_ROW) {
						throw refusal("BadInput", "That row holds too much.")
					}
					sql.run(
						`INSERT INTO data_rows (id, table_id, cells, schema, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						made.id,
						made.table,
						cells,
						home.schema,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created("row", made.id, { table: made.table, cells: cellsOf(cells) }, actor, key)
					return made.id
				}),
			),

		pasteRows: (paste: GridPaste, actor: Actor): ReadonlyArray<string> =>
			sql.atomically(() => {
				if (!Schema.is(GridPaste)(paste)) {
					throw refusal("BadInput", PASTE_LIMIT)
				}
				const key = gridKey(actor, paste.key)
				const prior = records.createdRowsUnder(key)
				if (prior.length !== 0) {
					if (
						prior.length !== paste.rows.length ||
						prior.some(({ record, now }, at) => {
							const asked = paste.rows[at]
							return (
								asked === undefined ||
								asked.id !== record ||
								!Schema.is(CreatedRow)(now) ||
								now.table !== paste.table ||
								cellsText(keptCells(sql, asked.cells)) !== cellsText(now.cells)
							)
						})
					) {
						throw refusal("IdTaken", "This paste was already accepted with different rows.")
					}
					return prior.map((row) => row.record)
				}
				if (records.firstUnder(key) !== undefined) {
					throw refusal("IdTaken")
				}
				made.addRows(paste.table, paste.rows, actor, key)
				return paste.rows.map((row) => row.id)
			}),

		/** Undo or redo only the preceding grid step, including when its reply was lost. */
		undoPaste: (table: string, from: string, actor: Actor, key: string) =>
			sql.atomically(() => {
				const source = records.gridRowsUnder(gridKey(actor, from), table, actor)
				if (source.length === 0) {
					throw refusal("NotFound")
				}
				const next = gridKey(actor, key)
				const prior = records.gridRowsUnder(next, table, actor)
				if (prior.length > 0 || records.firstUnder(next) !== undefined) {
					const lines = new Set(source.map((line) => line.seq))
					if (
						prior.length === 0 ||
						prior.some(({ undoes }) => undoes === null || !lines.has(undoes))
					) {
						throw refusal("IdTaken")
					}
					return prior.map((line) => line.record)
				}
				const kept = source.filter((line) => !line.changed)
				for (const [at, line] of kept.entries()) {
					records.undo(line.seq, actor, at === 0 ? next : `${next}${ADDED_WITH}${at}`)
				}
				return kept.map((line) => line.record)
			}),
		/**
		 * Adds rows together: all of them, or none when one is refused, which is said by its place.
		 * Their lines share the command's key, so one undo takes all of them back (`addedWith`).
		 */
		addRows: (
			tableId: string,
			list: ReadonlyArray<{ readonly id: string; readonly cells: Cells }>,
			actor: Actor,
			key: string,
		): void =>
			sql.atomically(() => {
				for (const [at, { id, cells }] of list.entries()) {
					try {
						made.addRow(
							{ id, table: tableId, cells },
							actor,
							at === 0 ? key : `${key}${ADDED_WITH}${at}`,
						)
					} catch (error) {
						throw isRefused(error) && list.length > 1
							? refusal(error.tag, `Row ${at + 1}: ${error.message}`)
							: error
					}
				}
			}),

		/**
		 * Writes some cells of a row, each as its writer saw it (`was`). Refused as Changed only
		 * when one of those cells has moved since; the row's other cells are as they are.
		 */
		setCells: (id: string, was: Cells, to: Cells, actor: Actor, key: string): DataRow =>
			row(
				records.once(key, () => {
					if (!Schema.is(Cells)(was) || !Schema.is(Cells)(to)) {
						throw refusal("BadInput", "Those aren't a row's cells.")
					}
					const now = keptCells(sql, to)
					const written = Object.keys(now)
					if (written.length === 0 || written.length > CELLS_A_WRITE) {
						throw refusal("BadInput", `A write sets 1 to ${CELLS_A_WRITE} cells.`)
					}
					const before = row(id)
					if (written.some((field) => !same(before.cells[field], was[field]))) {
						throw refusal("Changed")
					}
					// what is written is what is there: no change, so no line of history
					if (written.every((field) => same(before.cells[field], now[field]))) {
						return id
					}
					const full = cellsText({ ...before.cells, ...now })
					if (full.length > CELLS_A_ROW) {
						throw refusal("BadInput", "That row would hold too much.")
					}
					const wasParts = Object.fromEntries(
						written.map((field) => [field, before.cells[field] ?? null]),
					)
					records.editParts(
						"row",
						id,
						"cells",
						full,
						JSON.stringify(wasParts),
						JSON.stringify(now),
						actor,
						key,
					)
					return id
				}),
			),

		/** Assigns a row, or archives or restores it. */
		editRow: (
			id: string,
			field: typeof RowField.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): DataRow =>
			row(
				records.once(key, () => {
					records.edit("row", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Rows whose cells hold every word between them, in any order, archived ones too, at most
		 * `take` read: a search's. Those whose name (their first text cell) holds them all are read
		 * first, then the newest. Each other one says the cell that matched. A cell whose column is
		 * retired is not looked in, nor one that keeps an id and not words (UNREAD_KINDS).
		 */
		found: (asked: string, take: number, archived = true): ReadonlyArray<RowFound> => {
			const words = wordsOf(asked)
			if (words.length === 0) {
				return []
			}
			// SQLite lower() handles only ASCII. Fold the other letters that could match a
			// search word, using one bound list regardless of how many letters it contains.
			const replacements = new Map<string, string>()
			for (const letter of words.join("")) {
				const upper = letter.toUpperCase()
				const lower = searchFold(letter)
				if (upper > "\u007f" && upper !== lower && upper.toLowerCase() === lower) {
					replacements.set(upper, lower)
					if (lower === "σ") {
						replacements.set("ς", lower)
					}
				}
			}
			// A UTF-8 cell with one byte per character needs only SQLite lower().
			const folded = (value: string) =>
				replacements.size === 0
					? `lower(${value})`
					: `CASE WHEN length(CAST(${value} AS BLOB)) = length(${value}) THEN lower(${value}) ELSE (
				WITH RECURSIVE folded(line, n) AS (
					SELECT lower(${value}), 0
					UNION ALL
					SELECT replace(line, json_extract(?4, '$[' || n || '][0]'), json_extract(?4, '$[' || n || '][1]')), n + 1
					FROM folded WHERE n < json_array_length(?4)
				)
				SELECT line FROM folded WHERE n = json_array_length(?4)
			) END`
			return rows(
				sql,
				Schema.Struct({
					...RowRow.fields,
					tableTitle: Schema.String,
					fields: Schema.String,
				}),
				// each table's columns are read once: which is its name, and which a search looks in
				`WITH asked AS MATERIALIZED (SELECT ${folded("value")} AS word FROM json_each(?1)),
				looked AS MATERIALIZED (
					SELECT t.id, (
						SELECT '$."' || json_extract(field.value, '$.id') || '"' FROM json_each(t.fields) AS field
						WHERE NOT json_extract(field.value, '$.retired') AND ${KIND_KEPT} = 'text'
						ORDER BY field.key LIMIT 1
					) AS name, (
						SELECT json_group_object(json_extract(field.value, '$.id'), 1) FROM json_each(t.fields) AS field
						WHERE NOT json_extract(field.value, '$.retired')
							AND ${KIND_KEPT} NOT IN (SELECT value FROM json_each(?2))
					) AS cells FROM data_tables AS t
				)
				SELECT r.id, r.table_id AS "table", r.cells, r.schema, r.assignee, ${ROW_ARCHIVED} AS archived,
					r.created_by AS createdBy, r.created_at AS createdAt, r.updated_at AS updatedAt,
					t.title AS tableTitle, t.fields
				FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id JOIN looked ON looked.id = t.id
				WHERE ${archived ? "" : `NOT ${ROW_ARCHIVED} AND`} NOT EXISTS (
					SELECT 1 FROM asked WHERE NOT EXISTS (
						SELECT 1 FROM json_each(r.cells) AS cell
						WHERE instr(${folded("cell.value")}, asked.word) > 0
							AND json_extract(looked.cells, '$."' || cell.key || '"') IS NOT NULL
					)
				)
				ORDER BY looked.name IS NOT NULL AND NOT EXISTS (
					SELECT 1 FROM asked
					WHERE instr(${folded("COALESCE(json_extract(r.cells, looked.name), '')")}, asked.word) = 0
				) DESC, r.updated_at DESC, r.id LIMIT ?3`,
				JSON.stringify(words),
				JSON.stringify(UNREAD_KINDS),
				take,
				...(replacements.size === 0 ? [] : [JSON.stringify([...replacements])]),
			).map((each) => {
				const fields = fieldsOf(each.fields).filter((field) => !field.retired)
				const row = shownRow(each, fields)
				const text = fields.find((field) => field.kind === "text")
				const name = text === undefined ? null : row.cells[text.id]
				const title = typeof name === "string" ? name : ""
				const missing = words
					.filter((word) => !searchFold(title).includes(searchFold(word)))
					.join(" ")
				const held = fields.flatMap((field) => {
					const value = row.cells[field.id]
					const line =
						field === text ||
						UNREAD_KINDS.includes(field.kind) ||
						(typeof value !== "string" && typeof value !== "number")
							? undefined
							: lineHolding(cellSaid(value, field.kind), missing, "plain")
					return line === undefined ? [] : [{ column: field.name, line }]
				})
				return {
					id: row.id,
					table: row.table,
					title,
					tableTitle: each.tableTitle,
					archived: row.archived,
					cell: held.find(({ line }) => holdsEachWord(line, missing)) ?? held[0] ?? null,
				}
			})
		},

		/** Rows as their cards show them, by id; a row that is gone is left out. */
		cardsOf: (ids: ReadonlyArray<string>): ReadonlyArray<RowCard> =>
			rows(
				sql,
				Schema.Struct({ ...RowRow.fields, tableTitle: Schema.String, fields: Schema.String }),
				`SELECT r.id, r.table_id AS "table", r.cells, r.schema, r.assignee, ${ROW_ARCHIVED} AS archived,
					r.created_by AS createdBy, r.created_at AS createdAt, r.updated_at AS updatedAt,
					t.title AS tableTitle, t.fields
				FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id
				WHERE r.id IN (SELECT value FROM json_each(?))`,
				JSON.stringify(ids.slice(0, ROW_CARDS_A_READ)),
			).map((each) => {
				const fields = fieldsOf(each.fields)
				const row = shownRow(each, fields)
				const first = (kind: FieldKind) => {
					const field = fields.find((one) => one.kind === kind && !one.retired)
					const value = field === undefined ? undefined : row.cells[field.id]
					return typeof value === "string" ? value : null
				}
				return {
					id: row.id,
					name: first("text") ?? "",
					tableTitle: each.tableTitle,
					status: first("status"),
					archived: row.archived,
				}
			}),

		/**
		 * A person's open rows: assigned to them, not archived, in a table not archived, whose first
		 * status field's choice is in to do or doing. Doing first, then to do, each newest first.
		 */
		openFor: (person: string): ReadonlyArray<RowOpen> => {
			const assigned = rows(
				sql,
				Schema.Struct({ ...RowRow.fields, tableTitle: Schema.String, fields: Schema.String }),
				`SELECT r.id, r.table_id AS "table", r.cells, r.schema, r.assignee, r.archived,
					r.created_by AS createdBy, r.created_at AS createdAt, r.updated_at AS updatedAt,
					t.title AS tableTitle, t.fields
				FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id
				WHERE r.assignee = ? AND NOT ${ROW_ARCHIVED}
				ORDER BY r.updated_at DESC, r.id LIMIT 2000`,
				person,
			)
			const open = assigned.flatMap((each) => {
				const fields = fieldsOf(each.fields)
				const status = fields.find((field) => field.kind === "status" && !field.retired)
				const row = shownRow(each, fields)
				const value = status === undefined ? undefined : row.cells[status.id]
				const group = status?.choices.find((choice) => choice.name === value)?.group
				if (typeof value !== "string" || (group !== "todo" && group !== "doing")) {
					return []
				}
				const text = fields.find((field) => field.kind === "text" && !field.retired)
				const name = text === undefined ? "" : row.cells[text.id]
				return [
					{
						id: row.id,
						table: row.table,
						tableTitle: each.tableTitle,
						name: typeof name === "string" ? name : "",
						status: value,
						group,
					},
				]
			})
			return [
				...open.filter((row) => row.group === "doing"),
				...open.filter((row) => row.group === "todo"),
			].slice(0, ROWS_OPEN_SHOWN)
		},

		/**
		 * A table's rows a page at a time, oldest first, and in the order they were made where they
		 * were made in one moment (a paste's lines): after the last one a page held, as its
		 * cursor `created_at:id`. Archived ones only when asked for.
		 */
		rows: (
			tableId: string,
			page: { readonly take: number; readonly after?: string; readonly archived?: boolean },
		) => {
			const [at, after] =
				page.after === undefined
					? []
					: [Number(page.after.split(":")[0]), page.after.slice(page.after.indexOf(":") + 1)]
			if (
				page.after !== undefined &&
				(at === undefined ||
					!Number.isSafeInteger(at) ||
					after === undefined ||
					after === "" ||
					!any(
						sql,
						"SELECT 1 FROM data_rows WHERE table_id = ? AND id = ? AND created_at = ?",
						tableId,
						after,
						at,
					))
			) {
				throw refusal("BadInput", "That isn't a place in this table.")
			}
			const fields = columnsOf(tableId) ?? []
			const take = Math.min(Math.max(page.take, 1), 500)
			const found = rows(
				sql,
				RowRow,
				`SELECT ${ROW_COLUMNS} FROM data_rows
				WHERE table_id = ? AND archived = ? ${page.after === undefined ? "" : "AND (created_at > ? OR (created_at = ? AND rowid > (SELECT rowid FROM data_rows WHERE id = ?)))"}
				ORDER BY created_at, rowid LIMIT ?`,
				tableId,
				page.archived === true ? 1 : 0,
				...(page.after === undefined ? [] : [at ?? 0, at ?? 0, after ?? ""]),
				take + 1,
			).map((each) => shownRow(each, fields))
			const shown = found.slice(0, take)
			const last = shown.at(-1)
			return {
				rows: withLinks(shown),
				next: found.length > take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
				// how many there are, said once: with the first page
				total:
					page.after === undefined
						? found.length > take
							? countOf(tableId, page.archived === true)
							: shown.length
						: null,
				mark: markOf(sql),
			}
		},

		/** What moved among a table's live rows since a page read them: those rows alone (RowsMoved.ts). */
		rowsMoved: (tableId: string, since: number): RowsMoved => {
			const fields = columnsOf(tableId)
			if (fields === undefined) {
				return { _tag: "Whole" }
			}
			const links = fields.some((field) => field.kind === "link")
			const touched = touchedSince(sql, { id: tableId, links }, since)
			if (touched._tag === "Whole") {
				return { _tag: "Whole" }
			}
			const live = withLinks(
				rows(
					sql,
					RowRow,
					`SELECT ${ROW_COLUMNS} FROM data_rows WHERE id IN (SELECT value FROM json_each(?)) AND archived = 0`,
					JSON.stringify(touched.ids),
				).map((each) => shownRow(each, fields)),
			)
			const here = new Set(live.map((row) => row.id))
			return {
				_tag: "Moved",
				mark: markOf(sql),
				rows: live,
				gone: touched.ids.filter((id) => !here.has(id)),
				total: touched.placed ? countOf(tableId, false) : null,
			}
		},

		/**
		 * Checks rows bound for a table before any is written: each must be cells its fields take,
		 * and all of them must fit. Refused whole, with the first bad row named, counted from 1.
		 */
		checkRows: (tableId: string, list: ReadonlyArray<unknown>): ReadonlyArray<Cells> => {
			const home = readTable(tableId)
			if (home === undefined) {
				throw refusal("NotFound", "There's no such table.")
			}
			refuseArchived(home)
			if (list.length === 0) {
				throw refusal("BadInput", "There are no rows in it.")
			}
			const held =
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					"SELECT COUNT(*) AS count FROM data_rows WHERE table_id = ?",
					tableId,
				)[0]?.count ?? 0
			if (held + list.length > ROWS_A_TABLE) {
				throw refusal(
					"BadInput",
					`A table has at most ${ROWS_A_TABLE.toLocaleString("en")} rows: this one has room for ${Math.max(ROWS_A_TABLE - held, 0).toLocaleString("en")} more.`,
				)
			}
			return list.map((cells, at) => {
				const row = `Row ${(at + 1).toLocaleString("en")}`
				if (!Schema.is(Cells)(cells)) {
					throw refusal("BadInput", `${row} isn't a row of cells.`)
				}
				try {
					checkCells(sql, home.fields, {}, keptCells(sql, cells))
				} catch (error) {
					throw isRefused(error) ? refusal("BadInput", `${row}: ${error.message}`) : error
				}
				if (cellsText(cells).length > CELLS_A_ROW) {
					throw refusal("BadInput", `${row} holds too much.`)
				}
				return cells
			})
		},

		/**
		 * One batch of an import's rows, in one go: each row's id and key come from the import and
		 * its place, so a batch written again adds nothing twice. The batch's changes share the key
		 * range `import:<id>:batch:<n>:`, one group to undo; the import's whole range takes it all.
		 */
		// The import job's alone: it checked every row at the start, and checks each again here.
		addBatch: (
			importId: string,
			tableId: string,
			batch: number,
			list: ReadonlyArray<Cells>,
			actor: Actor,
		): number =>
			sql.atomically(() => {
				let added = 0
				list.forEach((cells, at) => {
					const place = batch * ROWS_A_BATCH + at + 1
					const id = `${importId}-r${place}`
					const fresh = readRow(id) === undefined
					made.addRow(
						{ id, table: tableId, cells },
						actor,
						`${batchKeys(importId, batch)[0]}${place}`,
					)
					added += fresh ? 1 : 0
				})
				return added
			}),
	}
	return made
}
