import type { Day } from "@kira/board/Values"
import type { Fact } from "./PropertyPickers.ts"
import type { IsoDate } from "./ui/uicontext/components/dates/DateMath.ts"

/**
 * How the screens say a time: one place, so a day reads the same on an issue,
 * a project, a thread and in settings.
 */

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

/** 20270331 as "2027-03-31", the day a date picker takes. */
export const dayToIso = (day: Day | null): IsoDate | null => {
	if (day === null) {
		return null
	}
	const digits = String(day)
	return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}

/** A date picker's "2027-03-31" as 20270331. */
export const dayFromIso = (iso: IsoDate | null): Day | null =>
	iso === null ? null : Number(iso.replaceAll("-", ""))

/** How soon a moment comes, shortly: "in 5m", "in 3h", "in 2d"; "now" once it has come. */
export const ahead = (at: number, now: number | null) => {
	if (now === null) {
		return ""
	}
	const minutes = Math.ceil((at - now) / 60_000)
	return minutes <= 0
		? "now"
		: minutes < 60
			? `in ${minutes}m`
			: minutes < 60 * 24
				? `in ${Math.round(minutes / 60)}h`
				: `in ${Math.round(minutes / (60 * 24))}d`
}

/** How an issue stands by the moment it is to have reached a status: "3h left", "2h late". */
export const slaLeft = (by: number, now: number): string => {
	const minutes = Math.max(1, Math.round(Math.abs(by - now) / 60_000))
	const long =
		minutes < 60
			? `${minutes}m`
			: minutes < 60 * 48
				? `${Math.round(minutes / 60)}h`
				: `${Math.round(minutes / (60 * 24))}d`
	return `${long} ${by > now ? "left" : "late"}`
}

/** The time an issue's SLA leaves it as one of its properties, red once it is late; none without one. */
export const slaFact = (by: number | null, now: number): ReadonlyArray<Fact> =>
	by === null
		? []
		: [
				{
					label: `Its SLA: by ${new Date(by).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}`,
					words: `SLA: ${slaLeft(by, now)}, ${new Date(by).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
					icon: "clock",
					tone: by <= now ? "danger" : "plain",
				},
			]

/**
 * How long ago a moment was, shortly: "just now", "5m ago", "3d ago". `now` is the shell's
 * shared time (`nowOf(h)`); before its first reading it is null and this says nothing.
 */
export const ago = (at: number, now: number | null) => {
	if (now === null) {
		return ""
	}
	const seconds = Math.max(0, (now - at) / 1000)
	const steps: ReadonlyArray<[number, string]> = [
		[60 * 60 * 24 * 365, "y"],
		[60 * 60 * 24 * 30, "mo"],
		[60 * 60 * 24, "d"],
		[60 * 60, "h"],
		[60, "m"],
	]
	for (const [size, unit] of steps) {
		if (seconds >= size) {
			return `${Math.floor(seconds / size)}${unit} ago`
		}
	}
	return "just now"
}

/** Today, as a date field holds it: "2027-03-31". */
export const todayIso = (now = new Date()): IsoDate =>
	`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`

/** Whether a day, "2027-03-31", is over by the clock of UTC. */
export const isOver = (day: string, now = new Date()): boolean =>
	day < now.toISOString().slice(0, 10)

/** 20270331 as "Mar 31", with the year when it isn't this one. */
export const dayLabel = (day: Day | null, now = new Date()) => {
	if (day === null) {
		return null
	}
	const date = new Date(Math.floor(day / 10_000), Math.floor((day % 10_000) / 100) - 1, day % 100)
	return date.getFullYear() === now.getFullYear()
		? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
		: date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

/** When a row was filed, for a list's narrow column: "Mar 31", or "Mar 2026" when it wasn't this year. */
export const filedOn = (at: number, now = new Date()) => {
	const date = new Date(at)
	return date.getFullYear() === now.getFullYear()
		? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
		: date.toLocaleDateString(undefined, { month: "short", year: "numeric" })
}

/** A moment's day in full: "Mar 31, 2027". */
export const fullDay = (at: number) =>
	new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" })

/** A moment in a line: the day and the hour, the year left to the full words: "Dec 11, 9:00 AM". */
export const shortMoment = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

/** A moment as the page names it, with its year: "Dec 11, 2026, 9:00 AM". */
export const fullMoment = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** The hour of a moment, here: "10:42 AM". */
export const clockTime = (at: number) =>
	new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" })

/** A moment as the browser words it, for a hover: every part of it. */
export const exactMoment = (at: number) => new Date(at).toLocaleString()

/** Whether two moments fall on one day, here. */
export const sameDay = (a: number, b: number) =>
	new Date(a).toDateString() === new Date(b).toDateString()

/**
 * When a moment was, here, in a line after other words: "today, 4:26 PM", "yesterday, 9:10 AM", else
 * "Dec 12", with the year when it isn't this one. Before the shell's first reading of the time, the date.
 */
export const dayWords = (at: number, now: number | null) => {
	const time = clockTime(at)
	if (now !== null && sameDay(at, now)) {
		return `today, ${time}`
	}
	if (now !== null && sameDay(at, now - DAY)) {
		return `yesterday, ${time}`
	}
	const date = new Date(at)
	return date.toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		...(now !== null && date.getFullYear() === new Date(now).getFullYear()
			? {}
			: { year: "numeric" }),
	})
}

/** Where a day begins in a conversation: "Today", "Yesterday", "Monday, December 7", with the year when it isn't this one. */
export const dayHeading = (at: number, now: number | null) => {
	if (now !== null && sameDay(at, now)) {
		return "Today"
	}
	if (now !== null && sameDay(at, now - DAY)) {
		return "Yesterday"
	}
	const date = new Date(at)
	return date.toLocaleDateString(undefined, {
		weekday: "long",
		month: "long",
		day: "numeric",
		...(now !== null && date.getFullYear() === new Date(now).getFullYear()
			? {}
			: { year: "numeric" }),
	})
}
