import { DateTime } from "effect"

// A schedule as a cron line in a time zone: minute, hour, day of the month, month and day of the
// week, each `*`, a number, a range `a-b`, a list `a,b`, or any of them with a step `/n`. Days of
// the week run 0 (Sunday) to 6; 7 is Sunday too. A day of the month may also be `31L`: the 31st,
// or the last day of a month too short to have one. As cron has it, when both the day of the month and
// the day of the week are given, a day that matches either one counts.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** How far ahead a slot is looked for: a line that names no day in that long names none. */
const LOOK_AHEAD_DAYS = 400

interface Field {
	readonly values: ReadonlySet<number>
	/** given as `*`: no limit */
	readonly any: boolean
}

export interface Cron {
	readonly minutes: ReadonlyArray<number>
	readonly hours: ReadonlyArray<number>
	readonly days: Field
	/** days of the month that fall on its last one where it is shorter */
	readonly orLast: ReadonlyArray<number>
	readonly months: ReadonlySet<number>
	readonly weekdays: Field
}

const fieldOf = (text: string, low: number, high: number): Field | undefined => {
	const values = new Set<number>()
	for (const part of text.split(",")) {
		const found = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/u.exec(part)
		if (found === null) {
			return undefined
		}
		const [, from = "", to, step] = found
		const start = from === "*" ? low : Number(from)
		const end =
			from === "*" ? high : to === undefined ? (step === undefined ? start : high) : Number(to)
		const by = step === undefined ? 1 : Number(step)
		if (start < low || end > high || start > end || by < 1) {
			return undefined
		}
		for (let value = start; value <= end; value += by) {
			values.add(value)
		}
	}
	return { values, any: text === "*" }
}

/** The days of the month of a line: the plain ones, and those written `31L`. */
const monthDaysOf = (
	text: string,
): { readonly days: Field; readonly orLast: ReadonlyArray<number> } | undefined => {
	const parts = text.split(",")
	const orLast = parts.flatMap((part) => (/^\d+L$/u.test(part) ? [Number(part.slice(0, -1))] : []))
	if (orLast.some((day) => day < 1 || day > 31)) {
		return undefined
	}
	const plain = parts.filter((part) => !/^\d+L$/u.test(part))
	const days =
		plain.length === 0 ? { values: new Set<number>(), any: false } : fieldOf(plain.join(","), 1, 31)
	return days === undefined ? undefined : { days, orLast }
}

/** A cron line read, or undefined for one that isn't. */
export const parseCron = (line: string): Cron | undefined => {
	const parts = line.trim().split(/\s+/u)
	if (parts.length !== 5) {
		return undefined
	}
	const [minute = "", hour = "", day = "", month = "", weekday = ""] = parts
	const minutes = fieldOf(minute, 0, 59)
	const hours = fieldOf(hour, 0, 23)
	const monthDays = monthDaysOf(day)
	const months = fieldOf(month, 1, 12)
	const weekdays = fieldOf(weekday, 0, 7)
	if (
		minutes === undefined ||
		hours === undefined ||
		monthDays === undefined ||
		months === undefined ||
		weekdays === undefined
	) {
		return undefined
	}
	const sunday = weekdays.values.has(7) ? new Set([...weekdays.values, 0]) : weekdays.values
	return {
		minutes: [...minutes.values].toSorted((a, b) => a - b),
		hours: [...hours.values].toSorted((a, b) => a - b),
		...monthDays,
		months: months.values,
		weekdays: { values: sunday, any: weekdays.any },
	}
}

/** A line's fields in order, each with what it may hold. */
const FIELDS = [
	{ name: "minute", lowest: 0, highest: 59 },
	{ name: "hour", lowest: 0, highest: 23 },
	{ name: "day of the month", lowest: 1, highest: 31 },
	{ name: "month", lowest: 1, highest: 12 },
	{ name: "day of the week", lowest: 0, highest: 7 },
] as const

/** Why a line isn't a cron line: its count of fields, or the first field that can't be read. */
type CronFault =
	| { readonly _tag: "Impossible" }
	| { readonly _tag: "Fields"; readonly count: number }
	| {
			readonly _tag: "Field"
			readonly field: (typeof FIELDS)[number]["name"]
			readonly text: string
			readonly lowest: number
			readonly highest: number
	  }

/** What is wrong with a line, or null for a cron line. */
export const cronFault = (line: string): CronFault | null => {
	const parts = line
		.trim()
		.split(/\s+/u)
		.filter((part) => part !== "")
	if (parts.length !== FIELDS.length) {
		return { _tag: "Fields", count: parts.length }
	}
	const cron = parseCron(line)
	if (cron !== undefined) {
		if (
			cron.weekdays.any &&
			cron.orLast.length === 0 &&
			![...cron.months].some(
				(month) => Math.min(...cron.days.values) <= new Date(Date.UTC(2000, month, 0)).getUTCDate(),
			)
		) {
			return { _tag: "Impossible" }
		}
		return null
	}
	const wrong = FIELDS.findIndex(({ name, lowest, highest }, at) => {
		const text = parts[at] ?? ""
		return name === "day of the month"
			? monthDaysOf(text) === undefined
			: fieldOf(text, lowest, highest) === undefined
	})
	const field = FIELDS[wrong]
	return field === undefined
		? null
		: {
				_tag: "Field",
				field: field.name,
				text: parts[wrong] ?? "",
				lowest: field.lowest,
				highest: field.highest,
			}
}

/** A fault said as the rest of a sentence about the line: "its minute, 61, isn't 0–59". */
export const cronFaultWords = (fault: CronFault): string => {
	switch (fault._tag) {
		case "Impossible":
			return "no selected month has a selected day"
		case "Fields":
			return `it has ${fault.count} ${fault.count === 1 ? "field" : "fields"}, not ${FIELDS.length}`
		case "Field":
			return `its ${fault.field}, ${fault.text}, isn't ${fault.lowest}–${fault.highest}`
	}
}

/** What reads a zone's clocks, and what sets them. */
interface Clock {
	readonly format: Intl.DateTimeFormat
	readonly zone: DateTime.TimeZone
}
const clocks = new Map<string, Clock>()
/** A zone's clock, made once; undefined for a zone that isn't one. */
const clockOf = (zone: string): Clock | undefined => {
	const kept = clocks.get(zone)
	if (kept !== undefined) {
		return kept
	}
	try {
		const format = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
		})
		const made = { format, zone: DateTime.zoneMakeNamedUnsafe(zone) }
		clocks.set(zone, made)
		return made
	} catch {
		return undefined
	}
}

/** Whether a time zone is one this can read. */
export const isZone = (zone: string): boolean => clockOf(zone) !== undefined

/** Minutes east of UTC at an instant, when the zone is known. */
export const minutesIn = (zone: string, at: number): number | undefined => {
	const clock = clockOf(zone)
	return clock === undefined ? undefined : offsetAt(clock, at) / MINUTE
}

/** A local calendar day (20261211), counting from the day of `at`. Unknown zones use UTC. */
export const dayIn = (zone: string, at: number, daysAfter = 0): number => {
	const clock = clockOf(zone)
	const wall = clock === undefined ? at : at + offsetAt(clock, at)
	const local = new Date(wall + daysAfter * DAY)
	return local.getUTCFullYear() * 10_000 + (local.getUTCMonth() + 1) * 100 + local.getUTCDate()
}

/** How far a zone is ahead of UTC at a moment, in milliseconds. */
const offsetAt = ({ format }: Clock, at: number): number => {
	const parts = Object.fromEntries(
		format.formatToParts(new Date(at)).map((part) => [part.type, Number(part.value)] as const),
	)
	const local = Date.UTC(
		parts["year"] ?? 1970,
		(parts["month"] ?? 1) - 1,
		parts["day"] ?? 1,
		parts["hour"] ?? 0,
		parts["minute"] ?? 0,
	)
	return local - Math.floor(at / MINUTE) * MINUTE
}

/**
 * The moment a wall-clock time in a zone falls on. One the clocks skip is as much later as they
 * skipped; one they read twice is the first.
 */
const momentOf = ({ zone }: Clock, wall: number): number =>
	DateTime.toEpochMillis(
		DateTime.makeZonedUnsafe(wall, {
			timeZone: zone,
			adjustForTimeZone: true,
			disambiguation: "compatible",
		}),
	)

/** Count minutes from a calendar day's midnight on the local clock before resolving the time zone. */
export const fromDayStart = (zone: string, day: number, minutes: number): number | undefined => {
	const clock = clockOf(zone)
	if (clock === undefined) {
		return undefined
	}
	const midnight = Date.UTC(Math.floor(day / 10_000), (Math.floor(day / 100) % 100) - 1, day % 100)
	return momentOf(clock, midnight + minutes * MINUTE)
}

const matchesDay = (cron: Cron, day: Date): boolean => {
	const dayOfMonth = day.getUTCDate()
	const weekday = day.getUTCDay()
	if (!cron.months.has(day.getUTCMonth() + 1)) {
		return false
	}
	const lastOfMonth = new Date(
		Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0),
	).getUTCDate()
	const byDay =
		cron.days.values.has(dayOfMonth) ||
		cron.orLast.some((each) => Math.min(each, lastOfMonth) === dayOfMonth)
	const byWeekday = cron.weekdays.values.has(weekday)
	return cron.days.any && cron.weekdays.any
		? true
		: cron.days.any
			? byWeekday
			: cron.weekdays.any
				? byDay
				: byDay || byWeekday
}

/** Compare ordinary wall-clock gaps once. Only dates around a clock change need individual instants. */
export const hasShortGap = (cron: Cron, zone: string, after: number, minimum: number): boolean => {
	const clock = clockOf(zone)
	if (clock === undefined) {
		return false
	}
	const times = cron.hours.flatMap((hour) =>
		cron.minutes.map((minute) => (hour * 60 + minute) * MINUTE),
	)
	const short = (slots: ReadonlyArray<number>) =>
		slots.some((at, i) => {
			const prior = slots[i - 1]
			return prior !== undefined && at > prior && at - prior < minimum
		})
	if (short(times)) {
		return true
	}
	const midnight = DAY + (times[0] ?? 0) - (times.at(-1) ?? 0) < minimum
	if (zone === "UTC" && !midnight) {
		return false
	}
	const start = Math.floor((after + offsetAt(clock, after)) / DAY) * DAY
	for (let index = 0; index < LOOK_AHEAD_DAYS; index += 1) {
		const day = start + index * DAY
		if (!matchesDay(cron, new Date(day))) {
			continue
		}
		const tomorrow = matchesDay(cron, new Date(day + DAY))
		if (midnight && tomorrow) {
			return true
		}
		if (zone !== "UTC" && offsetAt(clock, day - DAY) !== offsetAt(clock, day + 2 * DAY)) {
			const slots = times.map((time) => momentOf(clock, day + time))
			if (tomorrow) {
				slots.push(...times.map((time) => momentOf(clock, day + DAY + time)))
			}
			if (short(slots.sort((a, b) => a - b))) {
				return true
			}
		}
	}
	return false
}

/**
 * The first slot of the line after `after`, as a moment, in the zone; undefined when it names none
 * in the next year or so, or the zone isn't one.
 */
export const nextSlot = (cron: Cron, zone: string, after: number): number | undefined => {
	const clock = clockOf(zone)
	if (clock === undefined) {
		return undefined
	}
	// the wall-clock day `after` falls on, in the zone, as a UTC midnight to count days from
	const wallNow = after + offsetAt(clock, after)
	const firstDay = Math.floor(wallNow / DAY) * DAY
	for (let index = 0; index < LOOK_AHEAD_DAYS; index += 1) {
		const day = new Date(firstDay + index * DAY)
		if (!matchesDay(cron, day)) {
			continue
		}
		// Times come in the clocks' order, but one they skip falls after others that come later on
		// them: the first found stands only once the times up to what the clocks read at it are seen.
		let first: { readonly at: number; readonly read: number } | undefined
		for (const hour of cron.hours) {
			for (const minute of cron.minutes) {
				const wall = day.getTime() + hour * 60 * MINUTE + minute * MINUTE
				if (first !== undefined && wall >= first.read) {
					return first.at
				}
				const at = momentOf(clock, wall)
				if (at > after && (first === undefined || at < first.at)) {
					first = { at, read: at + offsetAt(clock, at) }
				}
			}
		}
		if (first !== undefined) {
			return first.at
		}
	}
	return undefined
}
