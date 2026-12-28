import type { Schema } from "effect"
import { cellGiven, tooLargeForCell } from "./CellText.ts"
import { linkedCell } from "./DataTables.ts"
import type { DataRow, DataTable, TableField } from "./DataTables.ts"
import { isList, isRecord } from "./JsonValues.ts"
import { isCalendarDay, onOneLineText } from "./Values.ts"

// An automation's steps that write a table's rows. A cell is named by its column's id, which a
// rename keeps, or by its name, as an agent writes it. What a run fills in is always text, so each
// cell is read as its column takes it before the door is asked; and what a step names is checked
// as it is saved, so a column taken away is a problem of the step and not a failed run.

type Json = Schema.Json

/** The tables, as far as a row step asks. */
interface TablesAsked {
	readonly get: (id: string) => DataTable | undefined
	readonly row: (id: string) => DataRow | undefined
	readonly list: (
		project: undefined,
		archived: boolean,
		inDocs: boolean,
	) => ReadonlyArray<{ readonly fields: ReadonlyArray<TableField> }>
}

const live = (fields: ReadonlyArray<TableField>) => fields.filter((field) => !field.retired)

/** A column by its name, on one line and in any case, or by its id. */
const columnNamed = (fields: ReadonlyArray<TableField>, name: string): TableField | undefined => {
	const wanted = onOneLineText(name).toLowerCase()
	return (
		live(fields).find((field) => onOneLineText(field.name).toLowerCase() === wanted) ??
		live(fields).find((field) => field.id === name)
	)
}

const templated = (value: Json | undefined) => JSON.stringify(value ?? null).includes("{{")
const textOf = (value: Json | undefined) => (typeof value === "string" ? value : "")

/** The table a step writes in, when what it was given says; undefined when only the run will. */
const tableOf = (tables: TablesAsked, command: string, input: { readonly [part: string]: Json }) =>
	command === "RowAdd"
		? tables.get(textOf(input["table"]).trim())
		: tables.get(tables.row(textOf(input["row"]).trim())?.table ?? "")

/** A row step's input with each cell read as its column takes it; any other command's as it is. */
export const rowInputRead = (tables: TablesAsked, command: string, input: Json): Json => {
	if ((command !== "RowAdd" && command !== "RowSet") || !isRecord(input)) {
		return input
	}
	const table = tableOf(tables, command, input)
	if (table === undefined) {
		return input
	}
	const read = (cells: Json) =>
		isRecord(cells)
			? Object.fromEntries(
					Object.entries(cells).map(([name, value]) => {
						const field = columnNamed(table.fields, name)
						return [name, field === undefined ? value : cellGiven(field, value)]
					}),
				)
			: cells
	return Object.fromEntries(
		Object.entries(input).map(([part, value]) => [
			part,
			part === "rows" && isList(value)
				? value.map(read)
				: part === "set" || part === "was"
					? read(value)
					: value,
		]),
	)
}

/** Whether a value written in the step itself is one its column takes; a person or a link is the run's to find. */
const takes = (field: TableField, value: Json): boolean => {
	const given = cellGiven(field, value)
	if (given === null) {
		return true
	}
	const offers = (name: Json) => field.choices.some((choice) => choice.name === name)
	switch (field.kind) {
		case "number":
			return typeof given === "number" && !tooLargeForCell(given)
		case "checkbox":
			return typeof given === "boolean"
		case "choice":
		case "status":
			return offers(given)
		case "multi":
			return isList(given) && given.every(offers)
		case "date":
			return typeof given === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(given) && isCalendarDay(given)
		case "url":
		case "email":
		case "phone":
			return typeof given === "string" && linkedCell(field.kind, given) !== undefined
		case "text":
		case "person":
			return typeof given === "string"
		case "link":
			return typeof given === "string" || isRecord(given)
	}
}

/** Why a row step can't run as the tables stand, in words; null when it can, or only its run can tell. */
export const rowStepProblem = (
	tables: TablesAsked,
	command: string,
	input: Json,
): string | null => {
	if (
		(command !== "RowAdd" && command !== "RowSet" && command !== "RowArchive") ||
		!isRecord(input)
	) {
		return null
	}
	const named = command === "RowAdd" ? input["table"] : input["row"]
	const table = tableOf(tables, command, input)
	if (table === undefined && !templated(named)) {
		return command === "RowAdd"
			? "Its table isn't here any more. Pick another."
			: "The row it names isn't here any more. Name another."
	}
	if (table?.archived === true) {
		return `Its table ${table.title} is archived. Pick another, or restore it.`
	}
	const added = input["rows"]
	const given = command === "RowAdd" ? (isList(added) ? added : []) : [input["set"], input["was"]]
	const cells = given.flatMap((each) => (isRecord(each) ? Object.entries(each) : []))
	const everywhere = table === undefined ? tables.list(undefined, false, true) : []
	for (const [name, value] of cells) {
		// a row only the run knows may be in any table, so its column has to be in one of them
		const field =
			table === undefined
				? everywhere.flatMap(({ fields }) => columnNamed(fields, name) ?? [])[0]
				: columnNamed(table.fields, name)
		if (field === undefined) {
			const gone = (table?.fields ?? []).find((each) => each.id === name)?.name ?? name
			return `${table === undefined ? "No table" : table.title} has ${table === undefined ? "a" : "no"} column ${gone}. Pick another, or take it out.`
		}
		if (table !== undefined && !templated(value) && !takes(field, value)) {
			if (
				field.kind === "number" &&
				(typeof value === "number" || typeof value === "string") &&
				tooLargeForCell(value)
			) {
				return `The value for ${field.name} is too large to store reliably as a number. Use a text column to keep every digit.`
			}
			return `${field.name} can't hold ${typeof value === "string" ? value : JSON.stringify(value)}: it is a ${field.kind} column.`
		}
	}
	return null
}
