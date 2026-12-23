import type { Day } from "@kira/board/Values"

// The ready-made spans of the filter's date fields, worked out from the clock when the filter is
// built, so a saved view that says "this week" always means the week it is opened in. Weeks run
// Monday to Sunday.

/** A day as the board keeps it: 2026-12-20 is 20261220. */
export const dayOf = (at: Date): Day =>
	at.getFullYear() * 10_000 + (at.getMonth() + 1) * 100 + at.getDate()

const plusDays = (at: Date, days: number): Date =>
	new Date(at.getFullYear(), at.getMonth(), at.getDate() + days)

/** The weekday a week starts on, for a calendar that asks: Monday. */
export const WEEK_STARTS_ON = 1

/** The Monday of the week a day falls in. */
const mondayOf = (at: Date): Date => plusDays(at, -((at.getDay() + 6) % 7))

/** What each due-date choice asks of the board: overdue still owed, due this week, or no due day. */
export const dueSpan = (preset: string, now: Date) => {
	switch (preset) {
		case "overdue":
			return { to: dayOf(plusDays(now, -1)), open: true as const }
		case "week":
			return { from: dayOf(mondayOf(now)), to: dayOf(plusDays(mondayOf(now), 6)) }
		case "none":
			return { none: true as const }
		default:
			return undefined
	}
}

/** When a day starts, in milliseconds. */
const startOf = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()

/** What each filed-or-changed choice asks of the board: a span of milliseconds, whole days. */
export const timeSpan = (preset: string, now: Date) => {
	switch (preset) {
		case "today":
			return { from: startOf(now), to: startOf(plusDays(now, 1)) - 1 }
		case "week":
			return { from: startOf(mondayOf(now)), to: startOf(plusDays(mondayOf(now), 7)) - 1 }
		case "month":
			return {
				from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
				to: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime() - 1,
			}
		default:
			return undefined
	}
}
