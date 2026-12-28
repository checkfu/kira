import { Option, Schema } from "effect"
import type { TableField } from "./DataTables.ts"

// What a person or a run wrote as text, read as a table's column takes it. A paste and an
// automation's row steps read a cell the same way.

/** How spreadsheets and people write a checkbox. */
const CHECKED_WORDS: ReadonlySet<string> = new Set(["true", "yes", "1", "x", "✓", "checked"])
const UNCHECKED_WORDS: ReadonlySet<string> = new Set(["false", "no", "0", "unchecked"])

const NUMBER = /^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u

/** The number a text says; undefined when it says none. */
export const numberIn = (text: string): number | undefined => {
	const trimmed = text.trim().replaceAll(/[ \u00a0\u202f]/gu, ",")
	const number = NUMBER.test(trimmed) ? Number(trimmed.replaceAll(",", "")) : Number.NaN
	return Number.isFinite(number) ? number : undefined
}

/** Adjacent integers outside this range can become the same numeric cell. */
export const tooLargeForCell = (value: number | string) => {
	const number = typeof value === "string" ? numberIn(value) : value
	return number !== undefined && Math.abs(number) > Number.MAX_SAFE_INTEGER
}

/** Whether a text says a checkbox is checked; undefined when it says neither. */
export const checkIn = (text: string): boolean | undefined => {
	const said = text.trim().toLowerCase()
	return CHECKED_WORDS.has(said) ? true : UNCHECKED_WORDS.has(said) ? false : undefined
}

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))
const readNames = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)))

/** Keep plain lists readable and quote a list that could be read as different choices. */
export const namesText = (names: ReadonlyArray<string>): string =>
	names[0]?.startsWith("[") || names.some((name) => /[,\n]/u.test(name))
		? JSON.stringify(names)
		: names.join(", ")

/** Older sheets used commas even inside a name. Keep a whole choice when the parts don't fit. */
export const namesIn = (
	text: string,
	offers?: (name: string) => boolean,
): ReadonlyArray<string> => {
	const list = text.trimStart().startsWith("[") ? Option.getOrUndefined(readNames(text)) : undefined
	const names =
		list ??
		text
			.split(/[,\n]/u)
			.map((name) => name.trim())
			.filter((name) => name !== "")
	return offers?.(text) && (names.length === 0 || !names.every(offers)) ? [text] : names
}

/**
 * A cell written as text, as the door takes it for its column: nothing written empties the cell. A
 * text its column can't read stays as it is, so the door refuses it in its own words.
 */
export const cellGiven = (field: TableField, value: Schema.Json): Schema.Json => {
	const offers = (name: string) => field.choices.some((choice) => choice.name === name)
	if (field.kind === "multi" && Array.isArray(value)) {
		// a list a run filled in arrives as one text
		return value.flatMap((each) =>
			typeof each !== "string" || offers(each) ? [each] : namesIn(each),
		)
	}
	if (typeof value !== "string") {
		return value
	}
	if (value.trim() === "") {
		return null
	}
	switch (field.kind) {
		case "number": {
			const number = numberIn(value)
			return number === undefined || tooLargeForCell(number) ? value : number
		}
		case "checkbox":
			return checkIn(value) ?? value
		case "multi":
			return namesIn(value)
		case "link":
			// a link of another row arrives as what the cell holds
			return value.trim().startsWith("{")
				? Option.getOrElse(readJson(value), () => value)
				: value.trim()
		case "choice":
		case "status":
		case "date":
		case "url":
		case "email":
		case "phone":
		case "person":
			return value.trim()
		case "text":
			return value
	}
}
