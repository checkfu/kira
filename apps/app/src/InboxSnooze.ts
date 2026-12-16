import type { SnoozeChoice } from "./ui/uicontext/components/Inbox.core.ts"

// What a notice can be put to sleep until: later today, tomorrow morning, next Monday morning, as
// the person's own clock reads them. Said from the moment the list was drawn, so each is a time to come.

const MORNING = 9
const LATER_MS = 3 * 60 * 60 * 1000

/** The morning `days` days on from `now`, at nine on the reader's clock. */
const morning = (now: number, days: number) => {
	const day = new Date(now)
	day.setDate(day.getDate() + days)
	day.setHours(MORNING, 0, 0, 0)
	return day.getTime()
}

/** The days to the next Monday after `now`: a Monday asks for the one a week on. */
const toMonday = (now: number) => (8 - new Date(now).getDay()) % 7 || 7

export const snoozeChoicesAt = (now: number): ReadonlyArray<SnoozeChoice> => [
	{ label: "Later today", until: new Date(now + LATER_MS).toISOString() },
	{ label: "Tomorrow", until: new Date(morning(now, 1)).toISOString() },
	{ label: "Next week", until: new Date(morning(now, toMonday(now))).toISOString() },
]
