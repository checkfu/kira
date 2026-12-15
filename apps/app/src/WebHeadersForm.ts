import { Schema } from "effect"
import type { WebHeaders } from "@kira/board/WebHeaders"
import {
	HeaderName,
	HeaderValue,
	HEADERS_MOST,
	writtenOut,
	writtenOutWords,
} from "@kira/board/WebHeaders"

// A web request's headers as a person fills them in: rows in the order written, a name and a value
// each. A row with neither is nothing yet, and is not saved.

export const HeaderRow = Schema.Struct({ name: Schema.String, value: Schema.String })
export type HeaderRow = typeof HeaderRow.Type

/** One change to the rows. */
export const HeadersEdit = Schema.Union([
	Schema.TaggedStruct("Added", {}),
	Schema.TaggedStruct("Named", { at: Schema.Int, name: Schema.String }),
	Schema.TaggedStruct("Valued", { at: Schema.Int, value: Schema.String }),
	/** what fills it in when it runs, put at the end of a value */
	Schema.TaggedStruct("Filled", { at: Schema.Int, text: Schema.String }),
	/** a secret picked: the header it is sent in, and where its value goes, as it was made */
	Schema.TaggedStruct("Signed", { at: Schema.Int, name: Schema.String, value: Schema.String }),
	Schema.TaggedStruct("Removed", { at: Schema.Int }),
])
export type HeadersEdit = typeof HeadersEdit.Type

export const headerRows = (headers: WebHeaders | undefined): ReadonlyArray<HeaderRow> =>
	Object.entries(headers ?? {}).map(([name, value]) => ({ name, value }))

export const editedHeaders = (
	rows: ReadonlyArray<HeaderRow>,
	edit: HeadersEdit,
): ReadonlyArray<HeaderRow> => {
	switch (edit._tag) {
		case "Added":
			return rows.length >= HEADERS_MOST ? rows : [...rows, { name: "", value: "" }]
		case "Named":
			return rows.map((row, at) => (at === edit.at ? { ...row, name: edit.name } : row))
		case "Valued":
			return rows.map((row, at) => (at === edit.at ? { ...row, value: edit.value } : row))
		case "Filled":
			return rows.map((row, at) =>
				at === edit.at
					? {
							...row,
							value: `${row.value}${row.value === "" || row.value.endsWith(" ") ? "" : " "}${edit.text}`,
						}
					: row,
			)
		case "Signed":
			return rows.map((row, at) => (at === edit.at ? { name: edit.name, value: edit.value } : row))
		case "Removed":
			return rows.filter((_, at) => at !== edit.at)
	}
}

/** The rows that say something, each name as it is sent. */
const said = (rows: ReadonlyArray<HeaderRow>) =>
	rows.flatMap((row) => {
		const name = row.name.trim()
		const value = row.value.trim()
		return name === "" && value === "" ? [] : [{ name, value }]
	})

// yes or no, not a guard: a refused name is still text, to be said back
const isName: (text: string) => boolean = Schema.is(HeaderName)
const isValue: (text: string) => boolean = Schema.is(HeaderValue)

/** Why the rows can't be saved as headers, in words; null when they can. */
export const unwrittenHeaders = (rows: ReadonlyArray<HeaderRow>): string | null => {
	const seen = new Set<string>()
	for (const { name, value } of said(rows)) {
		if (name === "") {
			return `Name the header that says "${value.slice(0, 40)}".`
		}
		if (!isName(name)) {
			return `"${name.slice(0, 40)}" isn't a header's name: use letters, digits and dashes, with no spaces or colon.`
		}
		if (seen.has(name.toLowerCase())) {
			return `It has two headers named ${name}: keep one.`
		}
		if (!isValue(value)) {
			return `The ${name} header is too long, or runs over more than one line.`
		}
		if (writtenOut(name, value)) {
			return writtenOutWords(name)
		}
		seen.add(name.toLowerCase())
	}
	return null
}

/** The rows as a step keeps them: no headers at all when none says anything. */
export const withHeaders = (rows: ReadonlyArray<HeaderRow>): { readonly headers?: WebHeaders } => {
	const kept = said(rows)
	return kept.length === 0
		? {}
		: { headers: Object.fromEntries(kept.map(({ name, value }) => [name, value])) }
}
