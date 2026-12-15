import type { EventOn } from "./AutomationEvents.ts"
import { cellsOf, CHECKED } from "./DataTables.ts"
import type { CellValue, FieldKind, TableField } from "./DataTables.ts"
import type { FieldWords, Holds } from "./FieldWords.ts"

// A table's row as an automation asks about it: each cell of a column its table has is a field of
// the row, named `cells.<column id>`, so renaming a column breaks nothing. A run is given the same
// cells by their columns' names, as a person writes them in a step.

const CELLS = "cells."

/** A column's cell as a field a trigger names. */
export const cellField = (column: string): string => `${CELLS}${column}`

/** The column a field is the cell of; undefined for a field of the row itself. */
export const columnIn = (field: string): string | undefined =>
	field.startsWith(CELLS) ? field.slice(CELLS.length) : undefined

/**
 * A path into a row as it is said: a cell by its column alone ("Stage", not "cells Stage"), and any
 * other path as it is.
 */
export const cellPath = (
	on: EventOn | undefined,
	path: ReadonlyArray<string>,
): ReadonlyArray<string> =>
	on === "row" && path.length > 1 && `${path[0]}.` === CELLS ? path.slice(1) : path

const live = (fields: ReadonlyArray<TableField>) => fields.filter((field) => !field.retired)

/**
 * A cell as a condition compares it: a day as a number, as an issue's due date is kept, so one is
 * before another; a link as one text; nothing as nothing.
 */
const keptAs = (kind: FieldKind, value: CellValue | undefined): string | number | null =>
	value === undefined || value === null
		? null
		: typeof value === "object"
			? `${value.type}:${value.id}`
			: kind === "date"
				? Number(String(value).replaceAll("-", ""))
				: value

/** Cells, as stored in a row or held by a line of its history, each as a field of the row. */
export const cellFields = (
	cells: unknown,
	fields: ReadonlyArray<TableField>,
): Readonly<Record<string, string | number | null>> => {
	const read = cellsOf(cells)
	return Object.fromEntries(
		live(fields).map(({ id, kind }) => [cellField(id), keptAs(kind, read[id])]),
	)
}

/**
 * The columns a line of a row's history moved, and what each was. A write may hold a column at the
 * value it had, which is no change of it.
 */
export const cellsMoved = (
	was: unknown,
	now: unknown,
	fields: ReadonlyArray<TableField>,
): Readonly<Record<string, string | number | null>> => {
	const read = cellsOf(was)
	const after = cellsOf(now)
	return Object.fromEntries(
		live(fields)
			.filter(({ id, kind }) => id in read && keptAs(kind, read[id]) !== keptAs(kind, after[id]))
			.map(({ id, kind }) => [cellField(id), keptAs(kind, read[id])]),
	)
}

/** What a step writes to take a column: its name, or its id where a name would break the path. */
export const columnPath = (column: { readonly id: string; readonly name: string }): string =>
	/[.{}]/u.test(column.name) ? column.id : column.name

/**
 * Cells by their columns' names, for a run. An empty one is there as nothing. Each text is cut at
 * `most`, and once they come to ten times that, the rest are left out of a run that isn't asked to
 * read a whole row.
 */
export const cellsNamed = (
	cells: unknown,
	fields: ReadonlyArray<TableField>,
	most: number,
	/** only the columns a line of history moved */
	only: "all" | "moved" = "all",
): Readonly<Record<string, CellValue>> => {
	const read = cellsOf(cells)
	let left = most * 10
	return Object.fromEntries(
		live(fields)
			.filter(({ id }) => only === "all" || id in read)
			.map((field): readonly [string, CellValue] => {
				const value = read[field.id] ?? null
				if (typeof value !== "string") {
					return [columnPath(field), value]
				}
				const room = Math.min(most, left)
				left -= Math.min(value.length, room)
				return [columnPath(field), value.length > room ? `${value.slice(0, room)}…` : value]
			}),
	)
}

/** What a column of a kind holds, as a condition's picker and its words read it. */
export const cellHolds = (kind: FieldKind, choices: ReadonlyArray<string> = []): Holds => {
	switch (kind) {
		case "number":
			return { _tag: "Number" }
		case "date":
			return { _tag: "Day" }
		case "choice":
		case "status":
			return { _tag: "Choice", words: Object.fromEntries(choices.map((name) => [name, name])) }
		case "checkbox":
			return { _tag: "Choice", words: { [CHECKED]: CHECKED } }
		case "person":
			return { _tag: "Named", of: "person", none: "no one" }
		case "text":
		case "multi":
		case "url":
		case "email":
		case "phone":
		case "link":
			return { _tag: "Text" }
	}
}

/** A column as a field in words, with its kind and what a step writes to take its cell. */
export interface ColumnWords extends FieldWords {
	readonly kind: FieldKind
	readonly path: string
}

/** A table's columns in words, each by the name its table gives it. */
export const columnsInWords = (fields: ReadonlyArray<TableField>): ReadonlyArray<ColumnWords> =>
	live(fields).map((field) => ({
		field: cellField(field.id),
		label: field.name,
		own: true,
		holds: cellHolds(
			field.kind,
			field.choices.map(({ name }) => name),
		),
		// a link is compared with nothing a person could type
		offered: field.kind !== "link",
		kind: field.kind,
		path: `cells.${columnPath(field)}`,
	}))
