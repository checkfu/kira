import { Predicate } from "effect"

// Time is data. Every timestamp a component takes is an ISO 8601 string; the component formats it
// for the reader with its `locale` and `timeZone` props (the reader's own when left out).

export interface TimeFormat {
	readonly locale?: string | undefined
	readonly timeZone?: string | undefined
}

const dateFormats = new Map<string, Intl.DateTimeFormat>()

const dateFormat = (locale: string | undefined, options: Intl.DateTimeFormatOptions) => {
	const key = `${locale ?? ""}|${JSON.stringify(options)}`
	let format = dateFormats.get(key)
	if (format === undefined) {
		format = new Intl.DateTimeFormat(locale, options)
		dateFormats.set(key, format)
	}
	return format
}

/**
 * An instant as the reader reads it: an ISO timestamp, epoch milliseconds or a Date, with `options`
 * (a medium date and a short time by default) in `locale` and `timeZone`. An ISO string that isn't a
 * date comes back unchanged; any other value that isn't one reads "".
 */
export const formatTime = (
	value: string | number | Date,
	format: TimeFormat = {},
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
) => {
	const date = Predicate.isDate(value) ? value : new Date(value)
	if (Number.isNaN(date.getTime())) {
		return typeof value === "string" ? value : ""
	}
	return dateFormat(format.locale, {
		...options,
		...(format.timeZone === undefined ? {} : { timeZone: format.timeZone }),
	}).format(date)
}

/** Two instants as one span, sharing what they share: "2:00 – 3:30 PM", "Nov 3 – 5". */
export const formatTimeRange = (
	start: string | number | Date,
	end: string | number | Date,
	format: TimeFormat = {},
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
) => {
	const from = new Date(start)
	const to = new Date(end)
	if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
		return ""
	}
	return dateFormat(format.locale, {
		...options,
		...(format.timeZone === undefined ? {} : { timeZone: format.timeZone }),
	}).formatRange(from, to)
}

/** The reader's time zone: "Europe/Berlin". */
export const readerTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The calendar day an instant falls on in `timeZone` (the reader's when left out): "2026-11-30". */
export const isoDay = (value: string | number | Date, timeZone?: string): string =>
	formatTime(
		value,
		{ locale: "en-CA", timeZone },
		{ year: "numeric", month: "2-digit", day: "2-digit" },
	).slice(0, 10)

/** A distance in time as words: `formatRelative(-1, "day")` reads "yesterday", `formatRelative(3, "hour")` "in 3 hours". */
export const formatRelative = (
	value: number,
	unit: Intl.RelativeTimeFormatUnit,
	locale?: string,
): string => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit)

const UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
	["day", 24 * 3600],
	["hour", 3600],
	["minute", 60],
]
const WEEK = 7 * 24 * 3600

const yearOf = (date: Date, timeZone: string | undefined) =>
	new Intl.DateTimeFormat("en", {
		year: "numeric",
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(date)

/**
 * How long ago (or until) `iso` is from `now`: "2 hours ago", "in 3 days". From a week away it's a
 * date instead ("Nov 3", or "Nov 3, 2024" in another year), since "47 days ago" makes people count.
 * Without `now`, the date and time. `narrow` says it as a phone's row has room for: "2h ago".
 */
export const relativeTime = (
	iso: string,
	now: string | undefined,
	format: TimeFormat = {},
	style: "long" | "narrow" = "long",
) => {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) {
		return iso
	}
	const reference = new Date(now ?? "")
	if (now === undefined || Number.isNaN(reference.getTime())) {
		return formatTime(iso, format)
	}
	const seconds = (date.getTime() - reference.getTime()) / 1000
	if (Math.abs(seconds) >= WEEK) {
		return formatTime(
			iso,
			format,
			yearOf(date, format.timeZone) === yearOf(reference, format.timeZone)
				? { month: "short", day: "numeric" }
				: { dateStyle: "medium" },
		)
	}
	const rtf = new Intl.RelativeTimeFormat(format.locale, { numeric: "auto", style })
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size) {
			return rtf.format(Math.round(seconds / size), unit)
		}
	}
	return rtf.format(0, "minute")
}

/** The calendar day an instant falls on in `timeZone`: its year, and days since 1970. */
const calendarDay = (date: Date, timeZone: string | undefined) => {
	const parts = new Intl.DateTimeFormat("en-CA", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		...(timeZone === undefined ? {} : { timeZone }),
	}).formatToParts(date)
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
	return {
		year: part("year"),
		day: Math.round(Date.UTC(part("year"), part("month") - 1, part("day")) / 86_400_000),
	}
}

/**
 * When something last happened, as a list of conversations says it: the time for today
 * ("7:34 PM"), "Yesterday", the weekday within the week ("Tuesday"), then the date ("Nov 12").
 * Relative to `now`, an ISO timestamp the app keeps, so a view never reads the clock.
 */
export const formatStamp = (iso: string, now: string, format: TimeFormat = {}) => {
	const date = new Date(iso)
	const today = new Date(now)
	if (Number.isNaN(date.getTime()) || Number.isNaN(today.getTime())) {
		return iso
	}
	const zone = format.timeZone === undefined ? {} : { timeZone: format.timeZone }
	const then = calendarDay(date, format.timeZone)
	const current = calendarDay(today, format.timeZone)
	const days = current.day - then.day
	if (days <= 0) {
		return new Intl.DateTimeFormat(format.locale, { timeStyle: "short", ...zone }).format(date)
	}
	if (days === 1) {
		const word = new Intl.RelativeTimeFormat(format.locale, { numeric: "auto" }).format(-1, "day")
		return word.charAt(0).toLocaleUpperCase(format.locale) + word.slice(1)
	}
	if (days < 7) {
		return new Intl.DateTimeFormat(format.locale, { weekday: "long", ...zone }).format(date)
	}
	return new Intl.DateTimeFormat(format.locale, {
		month: "short",
		day: "numeric",
		...(then.year === current.year ? {} : { year: "numeric" }),
		...zone,
	}).format(date)
}

/**
 * How long ago, in a sidebar's few characters: "now", "20m", "2h", "3d", "2w", then the date
 * ("Oct 3") after four weeks. A time in the future reads "now".
 */
export const formatAge = (iso: string, now: string, format: TimeFormat = {}) => {
	const ms = Date.parse(now) - Date.parse(iso)
	if (Number.isNaN(ms)) {
		return iso
	}
	const minutes = Math.floor(ms / 60_000)
	if (minutes < 1) {
		return "now"
	}
	if (minutes < 60) {
		return `${minutes}m`
	}
	const hours = Math.floor(minutes / 60)
	if (hours < 24) {
		return `${hours}h`
	}
	const days = Math.floor(hours / 24)
	if (days < 7) {
		return `${days}d`
	}
	if (days < 28) {
		return `${Math.floor(days / 7)}w`
	}
	return formatTime(iso, format, { month: "short", day: "numeric" })
}

/** A date and time for a run or a schedule: "Mon, Nov 30, 9:00 AM". Set `year` where calendar years must differ, `zone` to name the time zone. */
export const formatDateTime = (
	iso: string,
	where: TimeFormat,
	options?: { readonly zone?: boolean; readonly year?: boolean },
) =>
	formatTime(iso, where, {
		weekday: "short",
		month: "short",
		day: "numeric",
		...(options?.year === true ? { year: "numeric" } : {}),
		hour: "numeric",
		minute: "2-digit",
		...(options?.zone === true ? { timeZoneName: "short" } : {}),
	})

const unitFormats = new Map<string, Intl.NumberFormat>()
const unit = (
	value: number,
	name: "second" | "minute" | "hour",
	locale: string | undefined,
	digits = 0,
) => {
	const key = `${locale ?? ""}|${name}|${digits}`
	let format = unitFormats.get(key)
	if (format === undefined) {
		format = new Intl.NumberFormat(locale, {
			style: "unit",
			unit: name,
			unitDisplay: "short",
			maximumFractionDigits: digits,
		})
		unitFormats.set(key, format)
	}
	return format.format(value)
}

/** A length of time: "1.2 sec", "3 min 4 sec", "1 hr 2 min". */
export const formatDuration = (ms: number, locale?: string) => {
	const seconds = ms / 1000
	if (seconds < 60) {
		return unit(seconds, "second", locale, seconds < 10 ? 1 : 0)
	}
	const minutes = Math.floor(seconds / 60)
	if (minutes < 60) {
		const rest = Math.round(seconds - minutes * 60)
		return rest === 0
			? unit(minutes, "minute", locale)
			: `${unit(minutes, "minute", locale)} ${unit(rest, "second", locale)}`
	}
	const hours = Math.floor(minutes / 60)
	const rest = minutes - hours * 60
	return rest === 0
		? unit(hours, "hour", locale)
		: `${unit(hours, "hour", locale)} ${unit(rest, "minute", locale)}`
}

/** "2.4s", "1m 12s": how long a call took. */
export const formatElapsed = (ms: number) => {
	if (!Number.isFinite(ms) || ms < 0) {
		return "—"
	}
	if (ms < 1000) {
		return `${Math.max(0, Math.round(ms / 100) / 10)}s`
	}
	const s = Math.round(ms / 1000)
	if (s < 60) {
		return `${s}s`
	}
	const m = Math.floor(s / 60)
	if (m < 60) {
		return `${m}m ${s % 60}s`
	}
	return `${Math.floor(m / 60)}h ${m % 60}m`
}
