import { checkIn, namesIn, numberIn, tooLargeForCell } from "@kira/board/CellText"
import { FIRST_PREFIX, isCalendarDay } from "@kira/board/Values"
import { linkRead } from "./TableLinks.ts"
import { readTsv } from "./ui/uicontext/components/Tsv.ts"
import { CHECKED, choicesCell, linkedCell, ROWS_A_BATCH } from "@kira/board/DataTables"
import type { Cells, CellValue, TableField } from "@kira/board/DataTables"

// Rows pasted from a spreadsheet: lines of cells split by tabs, a quoted cell holding its own tabs,
// line breaks and doubled quotes. When the first line names the
// table's fields, it says which column is which, in any order; otherwise the columns are the live
// fields in their order. Each cell is read as its field's kind takes it; a cell that can't be is
// left empty and counted, so the rest of the paste goes in and the page says which were left out.

/** What a paste holds: its rows, and the fields its columns fill, in order. */
export interface Pasted {
	readonly conflict?: string
	readonly rows: ReadonlyArray<Cells>
	readonly columns: ReadonlyArray<TableField>
	/** column names the table has no field for: left out */
	readonly unknown: ReadonlyArray<string>
	/** cells their field could not read, by the row's place in the paste (from 1): left empty */
	readonly unread: ReadonlyArray<Unread>
}

/** A pasted cell its field's kind could not read. */
export interface Unread {
	readonly row: number
	readonly field: string
	readonly kind: TableField["kind"]
}

/** The fields a paste can fill: live ones. */
const pastable = (fields: ReadonlyArray<TableField>) => fields.filter((field) => !field.retired)

const blocked = (conflict: string): Pasted => ({
	rows: [],
	columns: [],
	unknown: [],
	unread: [],
	conflict,
})

/** What a cell says as its field's kind takes it, or undefined when the kind can't read it. */
const cellOf = (field: TableField, text: string, prefix: string): CellValue | undefined => {
	const trimmed = text.trim()
	if (trimmed === "") {
		return null
	}
	switch (field.kind) {
		case "link":
			return linkRead(trimmed, prefix)
		case "number":
			return numberIn(trimmed)
		case "date":
			return /^\d{4}-\d{2}-\d{2}$/u.test(trimmed) && isCalendarDay(trimmed) ? trimmed : undefined
		case "checkbox": {
			const checked = checkIn(trimmed)
			return checked === undefined ? undefined : checked ? CHECKED : null
		}
		case "url":
		case "email":
		case "phone":
			return linkedCell(field.kind, trimmed)
		case "multi": {
			const offers = (name: string) => field.choices.some((choice) => choice.name === name)
			const names = namesIn(trimmed, offers)
			return names.every(offers) ? choicesCell(names) : undefined
		}
		case "choice":
		case "status":
			return field.choices.some((choice) => choice.name === trimmed) ? trimmed : undefined
		default:
			return trimmed
	}
}

/** A paste as rows for a table with these fields, read as a spreadsheet writes them. Blank lines are skipped. */
export const pastedRows = (
	text: string,
	fields: ReadonlyArray<TableField>,
	/** the workspace's letters before an issue's number */
	prefix: string = FIRST_PREFIX,
): Pasted => {
	const lines = readTsv(text).filter((cells) => cells.some((cell) => cell.trim() !== ""))
	const live = pastable(fields)
	const first = (lines[0] ?? []).map((name) => name.trim())
	const byName = new Map(live.map((field) => [field.name.trim().toLowerCase(), field]))
	const named = first.map((name) => byName.get(name.toLowerCase()))
	const headed = named.some((field) => field !== undefined)
	const headings = headed ? first : []
	const columns: ReadonlyArray<TableField | undefined> = headed ? named : live
	const seen = new Map<string, number>()
	for (const [index, field] of named.entries()) {
		if (field === undefined) {
			continue
		}
		const earlier = seen.get(field.id)
		if (earlier !== undefined) {
			return blocked(
				`Columns ${earlier} and ${index + 1} both match ${field.name}. Keep just one column for this field.`,
			)
		}
		seen.set(field.id, index + 1)
	}
	const body = headed ? lines.slice(1) : lines
	const unread: Array<Unread> = []
	const rows: Array<Cells> = []
	for (const [row, line] of body.entries()) {
		const cells: Array<[string, CellValue]> = []
		for (const [at, text] of line.entries()) {
			const field = columns[at]
			if (field === undefined) {
				if (!headings[at] && text.trim() !== "") {
					const fix = headed
						? "Add the matching field name to the first line."
						: "Move this value to an existing column or add a column to the table."
					return blocked(`Row ${row + 1}, column ${at + 1} has no matching field. ${fix}`)
				}
				continue
			}
			const cell = cellOf(field, text, prefix)
			if (typeof cell === "number" && tooLargeForCell(cell)) {
				return blocked(
					`${field.name} in row ${row + 1} is too large to store reliably as a number. Use a text column to keep every digit.`,
				)
			}
			if (cell === undefined) {
				unread.push({ row: row + 1, field: field.name, kind: field.kind })
			}
			cells.push([field.id, cell ?? null])
		}
		rows.push(Object.fromEntries(cells))
	}
	return {
		columns: columns.filter((field): field is TableField => field !== undefined),
		unknown: headings.filter((name, at) => name !== "" && named[at] === undefined),
		rows,
		unread,
	}
}

/** What each kind could not read is, said of one cell and of several. */
const SAID_OF: Partial<Record<TableField["kind"], readonly [string, string]>> = {
	number: ["a number", "numbers"],
	date: ["a date", "dates"],
	checkbox: ["yes or no", "yes or no"],
	choice: ["a choice", "choices"],
	multi: ["a choice", "choices"],
	url: ["a web address", "web addresses"],
	link: ["an issue's key or a record's address", "keys or addresses"],
	email: ["an email address", "email addresses"],
	phone: ["a phone number", "phone numbers"],
	status: ["a choice", "choices"],
}

/** The first rows named, then how many more: "3 and 7", "1, 2, 3, 4, 5 and 2 more". */
const rowsSaid = (rows: ReadonlyArray<number>) => {
	const named = rows.slice(0, 5).map(String)
	const rest = rows.length - named.length
	if (rest > 0) {
		return `${named.join(", ")} and ${rest} more`
	}
	return named.length > 1
		? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
		: (named[0] ?? "")
}

export const unreadPreview = (cells: ReadonlyArray<Unread>) => {
	const shown = cells.slice(0, 5).map(({ field, row }) => `${field} in row ${row}`)
	const more = cells.length - shown.length
	return `Couldn't read ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}. These cells will be left empty.`
}

/** What a paste that was taken says. */
export const pastedNote = (count: number): string => {
	const rows = `${count.toLocaleString("en")} ${count === 1 ? "row" : "rows"}`
	return count > ROWS_A_BATCH
		? `Bringing in ${rows}: they show here a thousand at a time.`
		: `Pasted ${rows}.`
}

/** One line for the cells a paste left empty: how many, in which rows, and what they were not. */
export const leftOutNote = (unread: ReadonlyArray<Unread>): string => {
	const said = (each: Unread) => SAID_OF[each.kind] ?? ["a readable value", "readable values"]
	// by what they were not: a choice field and a status field both wanted a choice
	const nouns = [...new Set(unread.map((each) => said(each)[1]))]
	const parts = nouns.map((noun) => {
		const mine = unread.filter((each) => said(each)[1] === noun)
		const rows = [...new Set(mine.map((each) => each.row))]
		const single = mine.length === 1
		const one = mine[0] === undefined ? "" : said(mine[0])[0]
		return `${mine.length} ${single ? "cell" : "cells"} in ${rows.length === 1 ? "row" : "rows"} ${rowsSaid(rows)} ${single ? `wasn't ${one}` : `weren't ${noun}`}`
	})
	if (parts.length === 0) {
		return ""
	}
	return parts.length === 1
		? `${parts[0]}, and ${unread.length === 1 ? "was" : "were"} left empty.`
		: `${parts.join("; ")}. They were left empty.`
}
