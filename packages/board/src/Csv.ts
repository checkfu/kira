import { CHECKED, choicesIn } from "./DataTables.ts"
import type { DataRow, DataTable, TableField } from "./DataTables.ts"
import { linkSaid, passesFilters, rowOrder } from "./RowsAsked.ts"
import type { Called } from "./RowsAsked.ts"
import type { TableView } from "./TableViews.ts"

// What leaves kira as a sheet: comma-separated text, as spreadsheets read and write it.

/**
 * Words a spreadsheet would run as a formula. Anyone may have written them, and the file is opened by
 * someone else, so they get the apostrophe that makes them words. A signed number is left alone.
 */
const RUNS = /^[=+\-@\t\r]/u
const SIGNED = /^[+-][\d\s().,-]*$/u

const cell = (value: string | number): string => {
	const words =
		typeof value === "string" && RUNS.test(value) && !SIGNED.test(value)
			? `'${value}`
			: String(value)
	return /[",\r\n]/u.test(words) ? `"${words.replaceAll('"', '""')}"` : words
}

/** The rows as one text. It begins with the mark by which a spreadsheet knows it is UTF-8. */
export const csvOf = (rows: ReadonlyArray<ReadonlyArray<string | number>>): string =>
	`\uFEFF${rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("")}`

/** A cell in words, as its column is read: people, links and choices by name. */
const said = (field: TableField, row: DataRow, called: Called): string | number => {
	const value = row.cells[field.id]
	if (field.kind === "checkbox") {
		return value === CHECKED ? "true" : "false"
	}
	if (value === undefined || value === null) {
		return ""
	}
	if (typeof value === "object") {
		return linkSaid(value, row.links, called.prefix)
	}
	return field.kind === "multi"
		? choicesIn(value).join(", ")
		: field.kind === "person"
			? called.person(String(value))
			: value
}

/** A table as one of its views shows it: its columns in order, without the hidden, and its rows. */
export const tableCsv = (
	table: Pick<DataTable, "fields">,
	view: TableView,
	rows: ReadonlyArray<DataRow>,
	called: Called,
	locale?: string,
): string => {
	const live = table.fields.filter((field) => !field.retired)
	// the title's column is first and never hidden, as the grid has it
	const title = live.find((field) => field.kind === "text")
	const place = ({ id }: TableField) => {
		const at = view.order.indexOf(id)
		return at < 0 ? view.order.length : at
	}
	const columns = [
		...(title === undefined ? [] : [title]),
		...live
			.filter((field) => field !== title && !view.hidden.includes(field.id))
			.toSorted((a, b) => place(a) - place(b)),
	]
	const passes = passesFilters(table.fields, view.filters)
	const shown = rows.filter((row) => passes(row.cells))
	const inOrder =
		view.sort.length === 0
			? shown
			: shown.toSorted(rowOrder(table.fields, view.sort, called, locale))
	return csvOf([
		columns.map((field) => field.name),
		...inOrder.map((row) => columns.map((field) => said(field, row, called))),
	])
}
