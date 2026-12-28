import { catalogAction } from "@kira/board/ActCatalog"
import type { CatalogAppKey } from "@kira/board/ActCatalog"
import { actOf } from "@kira/board/AutomationActs"
import type { EventOn } from "@kira/board/AutomationEvents"
import { numberIn, tooLargeForCell } from "@kira/board/CellText"
import { LEEWAY_WORDS, Leeway } from "@kira/board/CodeSessionTypes"
import { Acts } from "@kira/board/DoorSchemas"
import { FIELDS } from "@kira/board/FieldWords"
import { FieldKind } from "@kira/board/DataTables"
import { isList, recordOf } from "@kira/board/JsonValues"
import { columnIn } from "@kira/board/RowEvents"
import type { ColumnWords } from "@kira/board/RowEvents"
import { Option, Schema, SchemaAST } from "effect"

// A step that does something in kira, as a form: each field of the command's input, typed by what
// the command's schema says it is, with its value in the step's input as JSON text. The form keeps
// the text, so whatever a person fills in and whatever they write as text are one thing.

/** What a field is, so a person fills it in with the right control. */
type ActFieldKind =
	| { readonly _tag: "Text" }
	| { readonly _tag: "Long" }
	| { readonly _tag: "Number" }
	| { readonly _tag: "Yes" }
	| { readonly _tag: "Choice"; readonly options: ReadonlyArray<string> }
	| { readonly _tag: "List" }

/** One field of a command's input. */
interface ActField {
	readonly name: string
	/** the field may be left out */
	readonly optional: boolean
	readonly kind: ActFieldKind
	/** a cell of the row the step writes: its column, and the part of the input that holds it */
	readonly cell?: Cell
}

/** Where a row step keeps its cells: a row to add, or the cells to set. */
const CELLS_IN = { RowAdd: "rows", RowSet: "set" } as const
export const Cell = Schema.Struct({
	/** the column's id, which the form writes: a rename keeps it */
	id: Schema.String,
	/** its name, by which an agent may have written it */
	name: Schema.String,
	kind: FieldKind,
	choices: Schema.Array(Schema.String),
	into: Schema.Literals(Object.values(CELLS_IN)),
})
export type Cell = typeof Cell.Type

/** The fields said at length: a description, a message, a prompt. */
const LONG = new Set(["description", "body", "markdown", "text", "prompt"])

const TEXT: ActFieldKind = { _tag: "Text" }

/** What a field's type is, once the parts that only say "may be left out" or "may be none" are set aside. */
const kindOf = (name: string, ast: SchemaAST.AST): ActFieldKind => {
	switch (ast._tag) {
		case "Union": {
			const kept = ast.types.filter((part) => part._tag !== "Undefined" && part._tag !== "Null")
			const first = kept.at(0)
			const words = kept.flatMap((part) =>
				part._tag === "Literal" && typeof part.literal === "string" ? [part.literal] : [],
			)
			if (kept.length > 0 && words.length === kept.length) {
				return { _tag: "Choice", options: words }
			}
			return kept.length === 1 && first !== undefined ? kindOf(name, first) : TEXT
		}
		case "Literal":
			return typeof ast.literal === "string" ? { _tag: "Choice", options: [ast.literal] } : TEXT
		case "Number":
			return { _tag: "Number" }
		case "Boolean":
			return { _tag: "Yes" }
		case "Arrays":
			return { _tag: "List" }
		default:
			return LONG.has(name) ? { _tag: "Long" } : TEXT
	}
}

/**
 * The fields of a command's input: those it needs first, then those that may be left out, each in
 * the order its schema lists them; none for a command that isn't one. SEEN: a message's "Body", the
 * one thing it needs, under six optional fields.
 */
export const actFieldsOf = (command: string): ReadonlyArray<ActField> => {
	const named = actOf(command)
	const ast = named === undefined ? undefined : Acts[named].input.ast
	const fields =
		ast !== undefined && SchemaAST.isObjects(ast)
			? ast.propertySignatures.map((field) => ({
					name: String(field.name),
					optional: SchemaAST.isOptional(field.type),
					kind: kindOf(String(field.name), field.type),
				}))
			: []
	return [...fields.filter((field) => !field.optional), ...fields.filter((field) => field.optional)]
}

/** The record an app's actions change, whose fields say how a value of theirs reads. */
const CHANGES = {
	issues: "issue",
	projects: "project",
	docs: "doc",
	chat: "message",
	designs: "design",
	whiteboards: "whiteboard",
	code: "code_session",
	tables: "row",
} as const satisfies Readonly<Record<CatalogAppKey, EventOn>>

/**
 * How each of a field's choices reads: as its record's own pages say it (FieldWords.ts), found by
 * the field that has all of them, so "was" reads as the status it is. Undefined for a choice no
 * field of the record has. SEEN: "In_progress" where the issue's page says "In Progress".
 */
export const choiceWords = (
	command: string,
	choices: ReadonlyArray<string>,
): Readonly<Record<string, string>> | undefined => {
	if (choices.every(isLeeway)) {
		return LEEWAY_LABELS
	}
	const app = catalogAction(command)?.app
	return app === undefined
		? undefined
		: FIELDS[CHANGES[app]].flatMap(({ holds }) =>
				holds._tag === "Choice" && choices.every((each) => holds.words[each] !== undefined)
					? [holds.words]
					: [],
			)[0]
}

const isLeeway = Schema.is(Leeway)
/** How much a session may do by itself, as the session's own page says it. */
const LEEWAY_LABELS = Object.fromEntries(
	Leeway.literals.map((each) => [each, LEEWAY_WORDS[each].label]),
)

const readInput = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)

/** A step's input as the object it is, when it is one. */
const objectOf = (text: string): Readonly<Record<string, Schema.Json>> | undefined =>
	Option.getOrUndefined(readInput(text === "" ? "{}" : text))

const readList = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)))
const listText = (items: ReadonlyArray<string>): string =>
	items.some((item) => item.includes(",")) ? JSON.stringify(items) : items.join(", ")
const listItems = (text: string): ReadonlyArray<string> =>
	Option.getOrUndefined(readList(text)) ??
	(text.includes("{{")
		? [text]
		: text
				.split(",")
				.map((item) => item.trim())
				.filter((item) => item !== ""))

/** The cells a row step's input holds, by column. */
const cellsIn = (held: Readonly<Record<string, Schema.Json>>, into: Cell["into"]) => {
	const part = held[into]
	return recordOf(isList(part) ? part[0] : part)
}

const sameName = (one: string, other: string) =>
	one.trim().toLowerCase() === other.trim().toLowerCase()

/** The key a cell is under: its column's name as an agent wrote it, or its id. */
const cellKey = (cells: Readonly<Record<string, Schema.Json>>, { id, name }: Cell): string =>
	Object.keys(cells).find((key) => sameName(key, name)) ?? id

const heldIn = (
	held: Readonly<Record<string, Schema.Json>> | undefined,
	{ name, cell }: ActField,
): Schema.Json | undefined => {
	if (held === undefined || cell === undefined) {
		return held?.[name]
	}
	const cells = cellsIn(held, cell.into)
	return cells[cellKey(cells, cell)]
}

/** What a field holds, as its control shows it: a list as words with commas between. */
export const fieldText = (input: string, field: ActField): string | undefined => {
	const value = heldIn(objectOf(input), field)
	if (value === undefined) {
		return objectOf(input) === undefined ? undefined : ""
	}
	if (value === null) {
		return ""
	}
	if (typeof value === "boolean") {
		return value ? "yes" : "no"
	}
	if (Array.isArray(value)) {
		return listText(value.map(String))
	}
	return typeof value === "object" ? JSON.stringify(value) : String(value)
}

/** What a person typed for a field, as the type the field has while it reads as one; none for nothing typed. */
const valueOf = ({ kind, cell }: ActField, text: string): Schema.Json | undefined => {
	const typed = text.trim()
	if (typed === "") {
		return undefined
	}
	switch (kind._tag) {
		case "Number": {
			if (cell === undefined) {
				const number = Number(typed)
				return Number.isFinite(number) ? number : text
			}
			const number = numberIn(typed)
			return number === undefined || tooLargeForCell(number) ? text : number
		}
		case "Yes":
			return typed === "yes" ? true : typed === "no" ? false : text
		case "List":
			return listItems(typed)
		case "Choice":
		case "Text":
		case "Long":
			return text
	}
}

/**
 * The input with one field set to what a person typed. Nothing typed takes the field out. Undefined
 * when the input isn't an object of fields, which is then written as text.
 */
export const withFieldText = (input: string, field: ActField, text: string): string | undefined => {
	const held = objectOf(input)
	if (held === undefined) {
		return undefined
	}
	const value = valueOf(field, text)
	if (field.cell !== undefined) {
		const { into } = field.cell
		const cells = cellsIn(held, into)
		const at = cellKey(cells, field.cell)
		const kept = Object.fromEntries(Object.entries(cells).filter(([key]) => key !== at))
		const set = value === undefined ? kept : { ...kept, [at]: value }
		return JSON.stringify({ ...held, [into]: into === "rows" ? [set] : set }, null, 2)
	}
	const rest = Object.fromEntries(Object.entries(held).filter(([name]) => name !== field.name))
	return JSON.stringify(value === undefined ? rest : { ...rest, [field.name]: value }, null, 2)
}

const rowIn = (table: string) => (table === "" ? {} : { table, rows: [{}] })

/** Shared fields stay. A new row starts in the trigger's table until another is picked. */
export const inputForCommand = (input: string, command: string, table = ""): string => {
	const held = objectOf(input) ?? {}
	const names = new Set(actFieldsOf(command).map((field) => field.name))
	const kept = Object.fromEntries(Object.entries(held).filter(([name]) => names.has(name)))
	return JSON.stringify(command === "RowAdd" ? { ...rowIn(table), ...kept } : kept, null, 2)
}

/** A step's input as the object it is: nothing for text that isn't one. */
export const inputOf = (text: string): Readonly<Record<string, Schema.Json>> => objectOf(text) ?? {}

/** What a field is picked from by name, when it names one of the workspace's things. */
type ActPicks = "person" | "project" | "channel" | "label"

const PICKED: ReadonlyMap<string, ActPicks> = new Map([
	["assignee", "person"],
	["lead", "person"],
	["project", "project"],
	["channel", "channel"],
	["labels", "label"],
])

/** What a field of an action is picked from, when it is one of the workspace's people, projects, channels or labels. */
export const picksOf = (field: ActField): ActPicks | undefined => PICKED.get(field.name)

/**
 * The words that stand for a thing in a field: a person by the address they sign in with, a channel
 * by its id (a rename keeps it), the rest by their name, which is what the commands take.
 */
export const pickedValue = (
	of: ActPicks,
	thing: { readonly id: string; readonly name: string },
): string => (of === "person" || of === "channel" ? thing.id : thing.name)

/** A list field's text with one more item put in it, unless it is there. */
export const withItem = (held: string, item: string): string => {
	const items = listItems(held)
	return items.includes(item) ? held : listText([...items, item])
}

// A message is posted in one place. Its form shows what it says, then where, as one choice that
// brings only that place's field, and keeps the rest (the words it quotes, the layer it is about,
// the message it answers) folded under More.

/** Where a message goes, as the form names it: the field of that place, and how a person reads it. */
export const MESSAGE_PLACES = [
	{ field: "channel", words: "A channel" },
	{ field: "issue", words: "An issue" },
	{ field: "project", words: "A project" },
	{ field: "doc", words: "A doc" },
] as const

/** The fields of a message that sit under More: not needed to post it. */
const MESSAGE_MORE = ["quote", "layer", "replyTo"]

/** The command whose form is laid out so. */
const POSTS_A_MESSAGE = "MessagePost"

/** A message's fields, split as its form shows them: the one it needs, the places, and those folded. */
export const messageLayout = (
	command: string,
):
	| {
			readonly needed: ReadonlyArray<ActField>
			readonly places: ReadonlyArray<ActField>
			readonly more: ReadonlyArray<ActField>
	  }
	| undefined => {
	if (command !== POSTS_A_MESSAGE) {
		return undefined
	}
	const fields = actFieldsOf(command)
	const named = (names: ReadonlyArray<string>) => fields.filter((each) => names.includes(each.name))
	return {
		needed: fields.filter((each) => !each.optional),
		places: named(MESSAGE_PLACES.map((place) => place.field)),
		more: named(MESSAGE_MORE),
	}
}

/** Where a step's input posts, when it names a place. */
export const placeIn = (input: string): (typeof MESSAGE_PLACES)[number]["field"] | undefined => {
	const held = objectOf(input)
	return MESSAGE_PLACES.find((place) => held !== undefined && held[place.field] !== undefined)
		?.field
}

/** The input kept for another place: what was written for the other places goes. */
export const withPlace = (input: string, place: string): string | undefined => {
	const held = objectOf(input)
	return held === undefined
		? undefined
		: JSON.stringify(
				Object.fromEntries(
					Object.entries(held).filter(
						([name]) => name === place || !MESSAGE_PLACES.some((each) => each.field === name),
					),
				),
				null,
				2,
			)
}

// A step that writes a table's row. Its form is the table, then a field for each of its columns.

const cellKind = ({ kind, choices }: Pick<Cell, "kind" | "choices">): ActFieldKind => {
	switch (kind) {
		case "number":
			return { _tag: "Number" }
		case "checkbox":
			return { _tag: "Yes" }
		case "choice":
		case "status":
			return { _tag: "Choice", options: choices }
		case "multi":
			return { _tag: "List" }
		case "text":
		case "date":
		case "url":
		case "email":
		case "phone":
		case "person":
		case "link":
			return TEXT
	}
}

/** The field a cell is filled in by. */
export const cellField = (cell: Cell): ActField => ({
	name: `cells.${cell.id}`,
	optional: true,
	kind: cellKind(cell),
	cell,
})

/** How a cell of a kind is written, where its column's name doesn't say. */
const WRITTEN: Partial<Record<Cell["kind"], string>> = {
	date: "as 2026-12-31",
	link: "an issue's key",
	multi: "with commas between",
}

/** What a cell's field is called: its column, and how it is written. */
export const cellLabel = ({ name, kind }: Cell): string => {
	const how = WRITTEN[kind]
	return how === undefined ? name : `${name} (${how})`
}

/** Whether a command writes cells, and where its input keeps them. */
export const cellsWritten = (command: string): Cell["into"] | undefined =>
	command === "RowAdd" || command === "RowSet" ? CELLS_IN[command] : undefined

/** A table's columns as the cells a row step writes. */
export const cellsOfColumns = (
	columns: ReadonlyArray<ColumnWords>,
	into: Cell["into"],
): ReadonlyArray<Cell> =>
	columns.flatMap((column) => {
		const id = columnIn(column.field)
		return id === undefined
			? []
			: [
					{
						id,
						name: column.label,
						kind: column.kind,
						choices: column.holds._tag === "Choice" ? Object.keys(column.holds.words) : [],
						into,
					},
				]
	})

/** Whether the form can show a row step's input: one that adds several rows is written as text. */
export const oneRow = (input: string): boolean => {
	const rows = objectOf(input)?.["rows"]
	return !isList(rows) || rows.length < 2
}

/**
 * Add a row has to name its table. Set cells can infer one for the picker because the row itself
 * names its table when the run comes to it.
 */
export const rowTable = (
	input: string,
	into: Cell["into"],
	picked: string | undefined,
	columns: ReadonlyMap<string, ReadonlyArray<ColumnWords>> | undefined,
	/** the table of the row that starts the automation */
	started?: string,
): string => {
	const held = objectOf(input) ?? {}
	if (into === "rows") {
		return typeof held["table"] === "string" ? held["table"] : ""
	}
	const [first] = Object.keys(cellsIn(held, "set"))
	const owner = [...(columns ?? [])].find(([, each]) =>
		each.some((column) => first !== undefined && columnIn(column.field) === first),
	)
	return picked ?? owner?.[0] ?? started ?? ""
}

/** The input for another table: the cells of the one before go. */
export const withTable = (input: string, command: string, table: string): string | undefined => {
	const held = objectOf(input)
	return held === undefined
		? undefined
		: JSON.stringify(
				command === "RowAdd"
					? rowIn(table)
					: Object.fromEntries(Object.entries(held).filter(([name]) => name === "row")),
				null,
				2,
			)
}
