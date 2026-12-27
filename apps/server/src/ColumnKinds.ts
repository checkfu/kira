import { checkIn, numberIn, tooLargeForCell } from "@kira/board/CellText"
import { CHECKED, choiceColors } from "@kira/board/DataTables"
import * as Schema from "effect/Schema"
import { DayText } from "@kira/board/Values"
import type { CellValue, NewField } from "@kira/board/DataTables"

// What kind a column of an export's table is. Its .csv says only words, so a column is text
// unless every value in it reads as one kind and nothing would be lost by keeping it as that:
// never a person, whose name alone doesn't say who they are.

const MONTHS = [
	"january",
	"february",
	"march",
	"april",
	"may",
	"june",
	"july",
	"august",
	"september",
	"october",
	"november",
	"december",
]

const isDay = Schema.is(DayText)
const dayOf = (year: string, month: number, day: string): string | undefined => {
	const text = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`
	return isDay(text) ? text : undefined
}

/** The day some words say, with its month named or the year first; one like 03/04/2024 says two. */
export const dayIn = (words: string): string | undefined => {
	if (isDay(words)) {
		return words
	}
	const [, month = "", day = "", year = ""] =
		/^([A-Za-z]{3,9}) (\d{1,2}), (\d{4})$/u.exec(words) ?? []
	const named = MONTHS.findIndex(
		(each) => each === month.toLowerCase() || each.slice(0, 3) === month.toLowerCase(),
	)
	return named < 0 ? undefined : dayOf(year, named + 1, day)
}

/** A number a cell can keep as one: not a code that starts with nought, nor one it would round. */
const countIn = (words: string): number | undefined => {
	const number = numberIn(words)
	return number === undefined ||
		tooLargeForCell(number) ||
		/^[+-]?0\d/u.test(words) ||
		words.replaceAll(/\D/gu, "").length > 15
		? undefined
		: number
}

const tickIn = (words: string): boolean | undefined =>
	/^(?:yes|no|true|false)$/iu.test(words) ? checkIn(words) : undefined

/** The most choices a column is taken to have. */
const MOST_CHOICES = 20

/** The few words a column says over and over; undefined when they are not few, or are lists. */
const choicesOf = (values: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
	const each = [...new Set(values)]
	return each.length <= MOST_CHOICES &&
		values.length >= each.length * 2 &&
		each.every((name) => name.length <= 100 && !/[\n,]/u.test(name))
		? each
		: undefined
}

/** A column of a table to come: its field, and what it keeps for the words of a cell. */
export interface Column {
	readonly field: NewField
	readonly cellOf: (words: string) => CellValue
}

/** The column some words make: the first is what its rows are called, and always text. */
export const columnOf = (
	named: Pick<NewField, "id" | "name">,
	words: ReadonlyArray<string>,
	first: boolean,
): Column => {
	const values = first ? [] : words.flatMap((each) => (each.trim() === "" ? [] : [each.trim()]))
	const every = (reads: (value: string) => CellValue | boolean | undefined) =>
		values.length > 0 && values.every((value) => reads(value) !== undefined)
	if (every(tickIn)) {
		return {
			field: { ...named, kind: "checkbox" },
			cellOf: (cell) => (tickIn(cell.trim()) === true ? CHECKED : null),
		}
	}
	if (every(countIn)) {
		return { field: { ...named, kind: "number" }, cellOf: (cell) => countIn(cell.trim()) ?? null }
	}
	if (every(dayIn)) {
		return { field: { ...named, kind: "date" }, cellOf: (cell) => dayIn(cell.trim()) ?? null }
	}
	const choices = choicesOf(values)
	if (choices !== undefined && choices.length > 0) {
		const made = choices.map((name) => ({ name }))
		const colors = choiceColors(made)
		return {
			field: {
				...named,
				kind: "choice",
				choices: made.map((choice, at) => ({ ...choice, color: colors[at] ?? "gray" })),
			},
			cellOf: (cell) => cell.trim() || null,
		}
	}
	return { field: { ...named, kind: "text" }, cellOf: (cell) => (cell === "" ? null : cell) }
}
