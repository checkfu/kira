import type { Query } from "effect/ui"

// How much of a table its page has read. A plain grid reads its rows as the reader goes down it. One
// that is filtered, searched, sorted, grouped or drawn as a board answers about the whole table, so
// the rest is read at once, and until it has been the page says how many rows it has looked through.

/**
 * How many pages of rows are read on without being asked for: 5,000 rows. Then it says what it looked
 * through, and one more asked for reads as many again.
 */
export const PAGES_AT_ONCE = 25

/** One list of rows as read: the live ones, or the archived. */
interface RowsRead {
	readonly read: number
	/** the pages they came in: a row that leaves changes how many were read, and never this */
	readonly pages: number
	/** how many the table has, by its first page; null from a board that doesn't say */
	readonly total: number | null
	readonly more: Query.More<unknown>["_tag"]
}

/** One list of rows as far as it has been read. */
export const rowsRead = (list: {
	readonly items: ReadonlyArray<unknown>
	readonly pages: ReadonlyArray<{ readonly total: number | null }>
	readonly more: { readonly _tag: RowsRead["more"] }
}): RowsRead => ({
	read: list.items.length,
	pages: list.pages.length,
	total: list.pages[0]?.total ?? null,
	more: list.more._tag,
})

/** How far the reading is: all of it, still going, or stopped short. */
export type Reading =
	| { readonly _tag: "Whole"; readonly total: number }
	| { readonly _tag: "Going"; readonly read: number; readonly total: number | null }
	| {
			readonly _tag: "Short"
			readonly read: number
			readonly total: number | null
			readonly why: "large" | "failed"
	  }

/** Whether the next page of this list is to be read without being asked for. */
export const readsOn = ({ pages, more }: RowsRead): boolean =>
	more === "Available" && pages % PAGES_AT_ONCE !== 0

/** Where reading a view that answers for the whole table has got to. */
export const readingOf = (lists: ReadonlyArray<RowsRead>): Reading => {
	const read = lists.reduce((sum, list) => sum + list.read, 0)
	const open = lists.filter(({ more }) => more !== "End")
	if (open.length === 0) {
		return { _tag: "Whole", total: read }
	}
	// a list read to its end has as many as were read, whatever its first page said then
	const total = lists.reduce<number | null>(
		(sum, list) =>
			sum === null || (list.more !== "End" && list.total === null)
				? null
				: sum + (list.more === "End" ? list.read : Math.max(list.total ?? 0, list.read)),
		0,
	)
	if (open.some(({ more }) => more === "Failed")) {
		return { _tag: "Short", read, total, why: "failed" }
	}
	return open.some((list) => list.more === "Loading" || readsOn(list))
		? { _tag: "Going", read, total }
		: { _tag: "Short", read, total, why: "large" }
}

const count = (n: number) => n.toLocaleString("en")
const ofAll = (read: number, total: number | null) =>
	total === null ? `the first ${count(read)} rows` : `${count(read)} of ${count(total)} rows`

/** What the page says of it, beside the filters; null when there is nothing to say. */
export const readingWords = (
	reading: Reading,
	/** how many rows are left by the filters and the words; null when nothing narrows them */
	left: number | null,
): string | null => {
	switch (reading._tag) {
		case "Whole": {
			return left === null ? null : `${count(left)} of ${count(reading.total)} rows`
		}
		case "Going": {
			return `Looking through ${ofAll(reading.read, reading.total)}`
		}
		case "Short": {
			const found = left === null ? "Shows" : `${count(left)} found in`
			const said = `${found} ${ofAll(reading.read, reading.total)}`
			return reading.why === "failed" ? `${said}: the rest couldn't be read` : said
		}
	}
}
