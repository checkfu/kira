import type { Cells, CellValue, TableField } from "@kira/board/DataTables"

// Rows pasted from a spreadsheet: lines of cells split by tabs. When the first line names the
// table's fields, it says which column is which, in any order; otherwise the columns are the live
// fields in their order. Each cell is read as its field's kind takes it, and a cell that can't be
// is passed on as written, so the board refuses the whole paste naming the row, before any goes in.

/** What a paste holds: its rows, and the fields its columns fill, in order. */
export interface Pasted {
	readonly rows: ReadonlyArray<Cells>
	readonly columns: ReadonlyArray<TableField>
	/** column names the table has no field for: left out */
	readonly unknown: ReadonlyArray<string>
}

/** The fields a paste can fill: live ones, of a kind words can say. */
const pastable = (fields: ReadonlyArray<TableField>) =>
	fields.filter((field) => !field.retired && field.kind !== "link")

const cellOf = (field: TableField, text: string): CellValue => {
	const trimmed = text.trim()
	if (trimmed === "") {
		return null
	}
	if (field.kind === "number") {
		const number = Number(trimmed.replaceAll(",", ""))
		return Number.isFinite(number) ? number : trimmed
	}
	return trimmed
}

const lineCells = (line: string) => line.replace(/\r$/u, "").split("\t")

/** A paste as rows for a table with these fields. Blank lines are skipped. */
export const pastedRows = (text: string, fields: ReadonlyArray<TableField>): Pasted => {
	const lines = text.split("\n").filter((line) => line.trim() !== "")
	const live = pastable(fields)
	const first = lines[0] === undefined ? [] : lineCells(lines[0])
	const byName = new Map(live.map((field) => [field.name.trim().toLowerCase(), field]))
	const named = first.map((name) => byName.get(name.trim().toLowerCase()))
	const headed = named.some((field) => field !== undefined)
	const columns: ReadonlyArray<TableField | undefined> = headed ? named : live
	const body = headed ? lines.slice(1) : lines
	return {
		columns: columns.filter((field): field is TableField => field !== undefined),
		unknown: headed
			? first.filter((_, at) => named[at] === undefined).map((name) => name.trim())
			: [],
		rows: body.map((line) =>
			Object.fromEntries(
				lineCells(line).flatMap((text, at) => {
					const field = columns[at]
					return field === undefined ? [] : [[field.id, cellOf(field, text)]]
				}),
			),
		),
	}
}
