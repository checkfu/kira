import { Schema } from "effect"
import { addDays, addMonths } from "../dates/DateMath.ts"
import type { IsoDate } from "../dates/DateMath.ts"
import { CompletedWindow } from "./Record.ts"
import type { Item, View } from "./Record.ts"

// Finished records: which of them a view shows, and in what order. The app says what finished means
// (a status field's Done and Canceled, and the date each was finished); the view holds the person's
// choice of window and order.

/** What makes a record finished, and when it was. */
export const Completion = /* @__PURE__ */ Schema.Struct({
	/** the field that says a record is finished: "status" */
	key: Schema.String,
	/** its values that mean finished: ["done", "canceled"] */
	values: Schema.Array(Schema.String),
	/** a date field holding when each was finished: "completedAt" */
	at: Schema.String,
})
export type Completion = typeof Completion.Type

export { CompletedWindow }

export const completedWindows: ReadonlyArray<CompletedWindow> = CompletedWindow.literals

/** Whether the record is finished. */
export const isCompleted = (completion: Completion, item: Item): boolean => {
	const value = item.values[completion.key]
	return typeof value === "string" && completion.values.includes(value)
}

const dayOf = (item: Item, completion: Completion): IsoDate | null => {
	const value = item.values[completion.at]
	return typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : null
}

const pad = (n: number) => String(n).padStart(2, "0")
const deviceToday = (now = new Date()): IsoDate =>
	`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

/** The first day a window keeps: a day, a week or a month before today. */
export const windowStart = (span: "day" | "week" | "month", today: IsoDate): IsoDate =>
	span === "day" ? addDays(today, -1) : span === "week" ? addDays(today, -7) : addMonths(today, -1)

/**
 * The records the view's window keeps: every unfinished one, and the finished ones it asks for. A
 * finished record with no date is kept only by "all".
 */
export const withinCompleted = (
	items: ReadonlyArray<Item>,
	view: Pick<View, "completed">,
	completion: Completion | undefined,
	today: IsoDate = deviceToday(),
): ReadonlyArray<Item> => {
	const span = view.completed ?? "all"
	if (completion === undefined || span === "all") {
		return items
	}
	if (span === "none") {
		return items.filter((item) => !isCompleted(completion, item))
	}
	const start = windowStart(span, today)
	return items.filter((item) => {
		if (!isCompleted(completion, item)) {
			return true
		}
		const day = dayOf(item, completion)
		return day !== null && day >= start
	})
}

/**
 * Sorted records with the finished ones reordered among themselves, latest finished first, when the
 * view asks for it. The unfinished keep their places.
 */
export const completedByRecency = (
	sorted: ReadonlyArray<Item>,
	view: Pick<View, "completedByRecency">,
	completion: Completion | undefined,
): ReadonlyArray<Item> => {
	if (completion === undefined || view.completedByRecency !== true) {
		return sorted
	}
	const done = sorted.filter((item) => isCompleted(completion, item))
	if (done.length < 2) {
		return sorted
	}
	const latest = [...done].sort((a, b) =>
		(dayOf(b, completion) ?? "").localeCompare(dayOf(a, completion) ?? ""),
	)
	let next = 0
	return sorted.map((item) => (isCompleted(completion, item) ? latest[next++]! : item))
}
