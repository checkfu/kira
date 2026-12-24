import { CHECKED, choicesIn } from "./DataTables.ts"
import type { DataRow, DataTable, TableField } from "./DataTables.ts"
import { dayText, PRIORITY_WORDS, STATUS_WORDS } from "./FieldWords.ts"
import type { IssueListed } from "./Issues.ts"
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

type Sheet = ReadonlyArray<ReadonlyArray<string | number>>

/** Rows to put after others already written. */
export const csvLines = (rows: Sheet): string =>
	rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("")

/** The rows as one text. It begins with the mark by which a spreadsheet knows it is UTF-8. */
export const csvOf = (rows: Sheet): string => `\uFEFF${csvLines(rows)}`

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
export const tableSheet = (
	table: Pick<DataTable, "fields">,
	view: Pick<TableView, "order" | "hidden" | "filters" | "sort">,
	rows: ReadonlyArray<DataRow>,
	called: Called,
	locale?: string,
): Sheet => {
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
	return [
		columns.map((field) => field.name),
		...inOrder.map((row) => columns.map((field) => said(field, row, called))),
	]
}

export const tableCsv = (...asked: Parameters<typeof tableSheet>): string =>
	csvOf(tableSheet(...asked))

/** What an issue is called where a sheet names it by id: people, bots, milestones and labels. */
interface IssueNames {
	readonly prefix: string
	readonly people: ReadonlyMap<string, string>
	readonly bots: ReadonlyMap<string, string>
	readonly milestones: ReadonlyMap<string, string>
	readonly labels: ReadonlyMap<string, string>
}

type IssueCell = (issue: IssueListed, names: IssueNames) => string | number
const named = (names: ReadonlyMap<string, string>, id: string | null | undefined) =>
	id === null || id === undefined ? "" : (names.get(id) ?? id)
const keyOf = (number: number | null | undefined, { prefix }: IssueNames) =>
	number === null || number === undefined ? "" : `${prefix}-${number}`

/** An issue's columns in a sheet: each with the property a list shows or hides it by, where it has one. */
const ISSUE_COLUMNS: ReadonlyArray<readonly [name: string, cell: IssueCell, property?: string]> = [
	["Key", (issue, names) => keyOf(issue.number, names)],
	["Title", (issue) => issue.title],
	["Status", (issue) => STATUS_WORDS[issue.status], "status"],
	["Priority", (issue) => PRIORITY_WORDS[issue.priority], "priority"],
	["Assignee", (issue, { people }) => named(people, issue.assignee), "assignee"],
	["Bot", (issue, { bots }) => named(bots, issue.delegate), "delegate"],
	["Project", (issue) => issue.projectTitle ?? "", "project"],
	["Milestone", (issue, { milestones }) => named(milestones, issue.milestone)],
	[
		"Labels",
		(issue, { labels }) => issue.labels.map((id) => named(labels, id)).join(", "),
		"labels",
	],
	["Due date", (issue) => dayText(issue.due) ?? "", "due"],
	["Estimate", (issue) => issue.estimate ?? "", "estimate"],
	["Parent", (issue, names) => keyOf(issue.parentNumber, names)],
	["Created", (issue) => new Date(issue.createdAt).toISOString(), "created"],
]

/** Issues as a sheet, in the order given, without the properties the list hides. */
export const issuesCsv = (
	issues: ReadonlyArray<IssueListed>,
	hidden: ReadonlyArray<string>,
	names: IssueNames,
): string => {
	const columns = ISSUE_COLUMNS.filter(
		([, , property]) => property === undefined || !hidden.includes(property),
	)
	return csvOf([
		columns.map(([name]) => name),
		...issues.map((issue) => columns.map(([, cellOf]) => cellOf(issue, names))),
	])
}
