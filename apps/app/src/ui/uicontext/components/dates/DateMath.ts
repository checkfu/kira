import { Schema } from "effect"

// Calendar dates, wall-clock times and time zones as plain ISO strings, with the arithmetic, the
// locale rules and the parsing the date and time inputs share. Everything here is pure: "today" and
// "now" come in as arguments, and days are counted as integers, so a daylight-saving change can't
// move a date. Intl supplies the locale's order, names, week start and hour cycle.

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/u
const isoTimePattern = /^\d{2}:\d{2}$/u

/** A calendar day, "2026-12-04": no time and no zone. */
export const IsoDate = Schema.String.check(Schema.isPattern(isoDatePattern)).annotate({
	description: "A calendar day as YYYY-MM-DD",
})
export type IsoDate = typeof IsoDate.Type

/** A wall-clock time, "09:30", 24-hour. */
export const IsoTime = Schema.String.check(Schema.isPattern(isoTimePattern)).annotate({
	description: "A wall-clock time as HH:mm, 24-hour",
})
export type IsoTime = typeof IsoTime.Type

/** A wall-clock date and time with no zone, "2026-12-04T09:30". */
export const IsoDateTime = Schema.String.check(
	Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u),
).annotate({
	description: "A local date and time as YYYY-MM-DDTHH:mm",
})
export type IsoDateTime = typeof IsoDateTime.Type

/** Two calendar days, both included, start first. */
export const DateRange = /* @__PURE__ */ Schema.Struct({ start: IsoDate, end: IsoDate })
export type DateRange = typeof DateRange.Type

/** An IANA time zone, "Europe/Berlin". */
export const TimeZoneId = Schema.String.annotate({
	description: "An IANA time zone such as Europe/Berlin",
})
export type TimeZoneId = typeof TimeZoneId.Type

/** Days that can't be picked, besides those outside min and max. */
export const UnavailableDates = /* @__PURE__ */ Schema.Struct({
	/** these days, such as holidays */
	dates: Schema.optional(Schema.Array(IsoDate)),
	/** these weekdays, 0 for Sunday to 6 for Saturday: [0, 6] is the weekend */
	weekdays: Schema.optional(Schema.Array(Schema.Int)),
})
export type UnavailableDates = typeof UnavailableDates.Type

// ── Days ─────────────────────────────────────────────────────────────────────────────────────────

export interface DateParts {
	readonly year: number
	readonly month: number
	readonly day: number
}

export const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

export const daysInMonth = (year: number, month: number) =>
	month === 2 ? (isLeapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** The ISO day for a year, month (1–12) and day, or null when that day doesn't exist. */
export const isoOf = (year: number, month: number, day: number): IsoDate | null =>
	Number.isInteger(year) &&
	Number.isInteger(month) &&
	Number.isInteger(day) &&
	year >= 1 &&
	year <= 9999 &&
	month >= 1 &&
	month <= 12 &&
	day >= 1 &&
	day <= daysInMonth(year, month)
		? `${pad(year, 4)}-${pad(month)}-${pad(day)}`
		: null

/** A day's year, month and day, or null when the text isn't a real ISO day. */
export const partsOf = (iso: string | null | undefined): DateParts | null => {
	if (iso === null || iso === undefined || !isoDatePattern.test(iso)) {
		return null
	}
	const year = Number(iso.slice(0, 4))
	const month = Number(iso.slice(5, 7))
	const day = Number(iso.slice(8, 10))
	return isoOf(year, month, day) === null ? null : { year, month, day }
}

export const isIsoDate = (text: string | null | undefined): text is IsoDate =>
	partsOf(text) !== null

// Days since 1970-01-01, from the civil calendar (proleptic Gregorian), in integers.
const epochDayOf = ({ year, month, day }: DateParts) => {
	const y = month <= 2 ? year - 1 : year
	const era = Math.floor(y / 400)
	const yoe = y - era * 400
	const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
	const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
	return era * 146_097 + doe - 719_468
}

const partsOfEpochDay = (n: number): DateParts => {
	const z = n + 719_468
	const era = Math.floor(z / 146_097)
	const doe = z - era * 146_097
	const yoe = Math.floor(
		(doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365,
	)
	const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
	const mp = Math.floor((5 * doy + 2) / 153)
	const day = doy - Math.floor((153 * mp + 2) / 5) + 1
	const month = mp + (mp < 10 ? 3 : -9)
	return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day }
}

/** Days since 1970-01-01. */
export const epochDay = (iso: IsoDate) => {
	const parts = partsOf(iso)
	if (parts === null) {
		throw new Error(`${iso} isn't a date.`)
	}
	return epochDayOf(parts)
}

/** The ISO day `n` days after 1970-01-01. */
export const fromEpochDay = (n: number): IsoDate => {
	const { year, month, day } = partsOfEpochDay(n)
	return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

/** Milliseconds at midnight UTC of the day: for Intl, which formats it with `timeZone: "UTC"`. */
export const utcMillis = (iso: IsoDate) => epochDay(iso) * 86_400_000

export const addDays = (iso: IsoDate, days: number): IsoDate => fromEpochDay(epochDay(iso) + days)

/** The same day `months` later, clamped to the month's last day: Jan 31 + 1 month is Feb 28 (or 29). */
export const addMonths = (iso: IsoDate, months: number): IsoDate => {
	const { year, month, day } = partsOf(iso)!
	const index = year * 12 + (month - 1) + months
	const y = Math.floor(index / 12)
	const m = index - y * 12 + 1
	return isoOf(y, m, Math.min(day, daysInMonth(y, m))) ?? iso
}

export const addYears = (iso: IsoDate, years: number) => addMonths(iso, years * 12)

/** Negative when `a` comes first. ISO days sort as text. */
export const compareDates = (a: IsoDate, b: IsoDate) => (a < b ? -1 : a > b ? 1 : 0)

export const minDate = (a: IsoDate, b: IsoDate) => (a <= b ? a : b)
export const maxDate = (a: IsoDate, b: IsoDate) => (a >= b ? a : b)

/** The day, moved inside `min` and `max` when they're given. */
export const clampDate = (iso: IsoDate, min?: IsoDate | null, max?: IsoDate | null): IsoDate => {
	if (min !== undefined && min !== null && iso < min) {
		return min
	}
	if (max !== undefined && max !== null && iso > max) {
		return max
	}
	return iso
}

/** 0 for Sunday to 6 for Saturday. */
export const weekdayOf = (iso: IsoDate) => (((epochDay(iso) + 4) % 7) + 7) % 7

export const startOfWeek = (iso: IsoDate, firstDay: number) =>
	addDays(iso, -((weekdayOf(iso) - firstDay + 7) % 7))
export const startOfMonth = (iso: IsoDate): IsoDate => `${iso.slice(0, 8)}01`
export const endOfMonth = (iso: IsoDate): IsoDate => {
	const { year, month } = partsOf(iso)!
	return isoOf(year, month, daysInMonth(year, month))!
}
export const startOfQuarter = (iso: IsoDate): IsoDate => {
	const { year, month } = partsOf(iso)!
	return isoOf(year, month - ((month - 1) % 3), 1)!
}
export const endOfQuarter = (iso: IsoDate) => endOfMonth(addMonths(startOfQuarter(iso), 2))

/** Days from `start` to `end`, both counted: one for a single day. */
export const daysBetween = (range: DateRange) => epochDay(range.end) - epochDay(range.start) + 1

/** The range with its ends in order. */
export const orderRange = (a: IsoDate, b: IsoDate): DateRange =>
	a <= b ? { start: a, end: b } : { start: b, end: a }

// ── Rules ────────────────────────────────────────────────────────────────────────────────────────

export interface DateRules {
	readonly min?: IsoDate | null | undefined
	readonly max?: IsoDate | null | undefined
	readonly unavailable?: UnavailableDates | undefined
}

/** The day can't be picked: outside min and max isn't counted here, only the listed days and weekdays. */
export const isUnavailable = (iso: IsoDate, unavailable: UnavailableDates | undefined) =>
	unavailable !== undefined &&
	((unavailable.dates ?? []).includes(iso) || (unavailable.weekdays ?? []).includes(weekdayOf(iso)))

/** min and max as given, or none when they contradict each other (min after max). */
export const boundsOf = (
	rules: DateRules,
): { readonly min: IsoDate | null; readonly max: IsoDate | null } => {
	const min = isIsoDate(rules.min) ? rules.min : null
	const max = isIsoDate(rules.max) ? rules.max : null
	return min !== null && max !== null && min > max ? { min: null, max: null } : { min, max }
}

/**
 * Why the day can't be picked, as a sentence for the field's error, or null when it can.
 * "Pick a date on or after Jan 1, 2027." · "Weekends aren't available."
 */
export const dateProblem = (iso: IsoDate, rules: DateRules, locale?: string): string | null => {
	const { min, max } = boundsOf(rules)
	const say = (day: IsoDate) => formatDate(day, locale, { dateStyle: "medium" })
	if (min !== null && max !== null && (iso < min || iso > max)) {
		return `Pick a date from ${say(min)} to ${say(max)}.`
	}
	if (min !== null && iso < min) {
		return `Pick a date on or after ${say(min)}.`
	}
	if (max !== null && iso > max) {
		return `Pick a date on or before ${say(max)}.`
	}
	const unavailable = rules.unavailable
	if (unavailable === undefined) {
		return null
	}
	if ((unavailable.dates ?? []).includes(iso)) {
		return `${say(iso)} isn't available.`
	}
	const weekdays = unavailable.weekdays ?? []
	if (weekdays.includes(weekdayOf(iso))) {
		if (weekdays.length === 2 && weekdays.includes(0) && weekdays.includes(6)) {
			return "Weekends aren't available. Pick a weekday."
		}
		const name = formatDate(iso, locale, { weekday: "long" })
		return `${name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)}s aren't available.`
	}
	return null
}

// ── Locale ───────────────────────────────────────────────────────────────────────────────────────

const formatters = new Map<string, Intl.DateTimeFormat>()
const formatter = (locale: string | undefined, options: Intl.DateTimeFormatOptions) => {
	const key = `${locale ?? ""}|${JSON.stringify(options)}`
	let found = formatters.get(key)
	if (found === undefined) {
		found = new Intl.DateTimeFormat(locale, options)
		formatters.set(key, found)
	}
	return found
}

/** The day as the reader writes it: `options` in `locale`. */
export const formatDate = (
	iso: IsoDate,
	locale?: string,
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
) => formatter(locale, { ...options, timeZone: "UTC" }).format(utcMillis(iso))

/** Two days as one phrase, "Dec 1 – 7, 2026", without repeating what they share. */
export const formatRange = (
	range: DateRange,
	locale?: string,
	options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
) => {
	const f = formatter(locale, { ...options, timeZone: "UTC" })
	return range.start === range.end
		? f.format(utcMillis(range.start))
		: f.formatRange(utcMillis(range.start), utcMillis(range.end))
}

export type DateSegment = "year" | "month" | "day"

/** The order a locale writes a numeric date in, and the mark between the parts: en-US month/day/year. */
export const dateLayout = (
	locale?: string,
): {
	readonly order: ReadonlyArray<DateSegment>
	readonly separator: string
	readonly suffix: string
} => {
	const parts = formatter(locale, {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		timeZone: "UTC",
	}).formatToParts(utcMillis("2026-11-23"))
	const order = parts.flatMap((p) =>
		p.type === "year" || p.type === "month" || p.type === "day" ? [p.type] : [],
	)
	const index = parts.findIndex((p) => p.type === order[0])
	const separator =
		parts[index + 1]?.type === "literal" ? parts[index + 1]!.value.trim() || " " : "/"
	const last = parts.at(-1)
	return {
		order: order.length === 3 ? order : ["month", "day", "year"],
		separator,
		suffix: last?.type === "literal" ? last.value.trim() : "",
	}
}

/** The weekday a locale's weeks start on, 0 for Sunday: Sunday in en-US, Monday in en-GB and de-DE. */
export const firstDayOfWeek = (locale?: string): number => {
	try {
		const tag = new Intl.Locale(new Intl.DateTimeFormat(locale).resolvedOptions().locale)
		const info = tag as {
			getWeekInfo?: () => { firstDay: number }
			weekInfo?: { firstDay: number }
		}
		const week = info.getWeekInfo?.() ?? info.weekInfo
		if (week !== undefined) {
			return week.firstDay % 7
		}
		const region = tag.maximize().region ?? ""
		return [
			"US",
			"CA",
			"MX",
			"BR",
			"JP",
			"KR",
			"IL",
			"PH",
			"TW",
			"HK",
			"IN",
			"SA",
			"ZA",
			"AU",
		].includes(region)
			? 0
			: 1
	} catch {
		return 1
	}
}

/** The locale writes times on a 12-hour clock with AM and PM: en-US yes, en-GB and de-DE no. */
export const uses12Hour = (locale?: string) => {
	const cycle = formatter(locale, { hour: "numeric", timeZone: "UTC" }).resolvedOptions().hourCycle
	return cycle === "h11" || cycle === "h12"
}

/** The locale's words for AM and PM. */
export const dayPeriods = (locale?: string): readonly [string, string] => {
	const f = formatter(locale, { hour: "numeric", hourCycle: "h12", timeZone: "UTC" })
	const am = f.formatToParts(9 * 3_600_000).find((p) => p.type === "dayPeriod")?.value ?? "AM"
	const pm = f.formatToParts(21 * 3_600_000).find((p) => p.type === "dayPeriod")?.value ?? "PM"
	return [am, pm]
}

/** The period comes before the hour in this locale (as in ja and ko). */
export const periodFirst = (locale?: string) => {
	const parts = formatter(locale, {
		hour: "numeric",
		minute: "2-digit",
		hourCycle: "h12",
		timeZone: "UTC",
	}).formatToParts(9 * 3_600_000)
	return parts.findIndex((p) => p.type === "dayPeriod") < parts.findIndex((p) => p.type === "hour")
}

/** Month names in the locale, January first. */
export const monthNames = (locale?: string, width: "long" | "short" = "long") =>
	Array.from({ length: 12 }, (_, i) =>
		formatter(locale, { month: width, timeZone: "UTC" }).format(utcMillis(isoOf(2026, i + 1, 1)!)),
	)

// ── Times ────────────────────────────────────────────────────────────────────────────────────────

export interface TimeParts {
	readonly hour: number
	readonly minute: number
}

export const isoTimeOf = (hour: number, minute: number): IsoTime | null =>
	Number.isInteger(hour) &&
	Number.isInteger(minute) &&
	hour >= 0 &&
	hour <= 23 &&
	minute >= 0 &&
	minute <= 59
		? `${pad(hour)}:${pad(minute)}`
		: null

export const timePartsOf = (iso: string | null | undefined): TimeParts | null => {
	if (iso === null || iso === undefined || !isoTimePattern.test(iso)) {
		return null
	}
	const hour = Number(iso.slice(0, 2))
	const minute = Number(iso.slice(3, 5))
	return isoTimeOf(hour, minute) === null ? null : { hour, minute }
}

export const isIsoTime = (text: string | null | undefined): text is IsoTime =>
	timePartsOf(text) !== null

export const minutesOf = (iso: IsoTime) => {
	const t = timePartsOf(iso)!
	return t.hour * 60 + t.minute
}

export const timeOfMinutes = (minutes: number): IsoTime => {
	const m = ((Math.round(minutes) % 1440) + 1440) % 1440
	return isoTimeOf(Math.floor(m / 60), m % 60)!
}

/** The time as the reader writes it: "9:30 PM" in en-US, "21:30" in en-GB and de-DE. */
export const formatTimeOfDay = (iso: IsoTime, locale?: string, hour12?: boolean) =>
	formatter(locale, {
		hour: "numeric",
		minute: "2-digit",
		timeZone: "UTC",
		...(hour12 === undefined ? {} : { hour12 }),
	}).format(minutesOf(iso) * 60_000)

/** Every `step` minutes from midnight: the choices of a time list. */
export const timeSlots = (step: number): ReadonlyArray<IsoTime> => {
	const size = Math.max(1, Math.min(720, Math.round(step)))
	return Array.from({ length: Math.ceil(1440 / size) }, (_, i) => timeOfMinutes(i * size))
}

// ── Parsing ──────────────────────────────────────────────────────────────────────────────────────

const weekdayWords = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const englishMonths = [
	"jan",
	"feb",
	"mar",
	"apr",
	"may",
	"jun",
	"jul",
	"aug",
	"sep",
	"oct",
	"nov",
	"dec",
]

export const normalize = (text: string) =>
	text
		.normalize("NFKC")
		.toLocaleLowerCase()
		.replaceAll(/[‎‏  ]/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim()

const strip = (word: string) => word.normalize("NFD").replaceAll(/\p{M}/gu, "").replaceAll(".", "")

/** Which month a word names, in the locale or in English: "mar", "March", "März" → 3. */
export const monthOfWord = (word: string, locale?: string): number | null => {
	const w = strip(word)
	if (w.length < 3) {
		return null
	}
	const names = [...monthNames(locale, "long"), ...monthNames(locale, "short")].map((n) =>
		strip(n.toLocaleLowerCase()),
	)
	for (let i = 0; i < 24; i++) {
		if (names[i]!.startsWith(w) || w.startsWith(names[i]!)) {
			return (i % 12) + 1
		}
	}
	const english = englishMonths.findIndex((m) => w.startsWith(m))
	return english === -1 ? null : english + 1
}

const weekdayOfWord = (word: string): number | null => {
	const w = strip(word)
	if (w.length < 2) {
		return null
	}
	const i = weekdayWords.findIndex((d) => w.startsWith(d) || (w.length >= 3 && d.startsWith(w)))
	return i === -1 ? null : i
}

const fullYear = (text: string) => {
	const n = Number(text)
	return text.length <= 2 ? 2000 + n : n
}

export interface ParseContext {
	/** the reader's locale, for the order of a numeric date and the month names */
	readonly locale?: string | undefined
	/** today, for words like "tomorrow" and "next fri", and for a date typed without a year */
	readonly today?: IsoDate | undefined
	/** the weekday weeks start on, for "next week" */
	readonly firstDay?: number | undefined
}

/** A phrase like "today", "tomorrow", "next fri", "in 3 days", "2 weeks ago", "end of month", "+3d". */
const parseRelative = (text: string, today: IsoDate, firstDay: number): IsoDate | null => {
	if (text === "today" || text === "now" || text === "tod") {
		return today
	}
	if (text === "tomorrow" || text === "tmr" || text === "tom" || text === "tmrw") {
		return addDays(today, 1)
	}
	if (text === "yesterday") {
		return addDays(today, -1)
	}
	if (text === "next week") {
		return addDays(startOfWeek(today, firstDay), 7)
	}
	if (text === "last week") {
		return addDays(startOfWeek(today, firstDay), -7)
	}
	if (text === "next month") {
		return startOfMonth(addMonths(today, 1))
	}
	if (text === "last month") {
		return startOfMonth(addMonths(today, -1))
	}
	if (text === "next year") {
		return isoOf(partsOf(today)!.year + 1, 1, 1)
	}
	if (text === "end of month" || text === "eom") {
		return endOfMonth(today)
	}
	if (text === "end of week" || text === "eow") {
		return addDays(startOfWeek(today, firstDay), 6)
	}
	const units: Record<string, (n: number) => IsoDate> = {
		d: (n) => addDays(today, n),
		w: (n) => addDays(today, n * 7),
		m: (n) => addMonths(today, n),
		y: (n) => addYears(today, n),
	}
	const unitOf = (word: string) =>
		word.startsWith("d")
			? "d"
			: word.startsWith("w")
				? "w"
				: word.startsWith("mo") || word === "m"
					? "m"
					: word.startsWith("y")
						? "y"
						: null
	const ahead =
		/^(?:in )?\+?(\d{1,3}) ?(d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)$/u.exec(text)
	if (
		ahead !== null &&
		(text.startsWith("in ") || text.startsWith("+") || /^\d+ ?[dwmy]$/u.test(text))
	) {
		const unit = unitOf(ahead[2]!)
		return unit === null ? null : units[unit]!(Number(ahead[1]))
	}
	const ago = /^(?:-(\d{1,3}) ?([dwmy])|(\d{1,3}) (days?|weeks?|months?|years?) ago)$/u.exec(text)
	if (ago !== null) {
		const unit = unitOf(ago[2] ?? ago[4]!)
		return unit === null ? null : units[unit]!(-Number(ago[1] ?? ago[3]))
	}
	const weekday = /^(next |this |last |on )?([a-z]+)$/u.exec(text)
	if (weekday !== null) {
		const target = weekdayOfWord(weekday[2]!)
		if (target === null) {
			return null
		}
		const current = weekdayOf(today)
		const mode = weekday[1]?.trim()
		if (mode === "last") {
			return addDays(today, -((current - target + 7) % 7 || 7))
		}
		// "fri" and "this fri" are the coming one; "next fri" skips a Friday that's still this week
		const days = (target - current + 7) % 7 || 7
		if (mode === "next") {
			const thisWeekEnd = addDays(startOfWeek(today, firstDay), 6)
			const coming = addDays(today, days)
			return coming <= thisWeekEnd ? addDays(coming, 7) : coming
		}
		return addDays(today, days)
	}
	return null
}

/**
 * The day a person typed or pasted, or null: ISO ("2026-03-05", or a timestamp's day), the locale's
 * numeric order ("3/5/2026" in en-US, "05.03.2026" in de-DE, a 2-digit year in this century), a month
 * name ("Mar 5", "5 March 2026", "5. März"), or words ("today", "tomorrow", "next fri", "in 2 weeks").
 * A date without a year takes today's year.
 */
export const parseDate = (input: string, context: ParseContext = {}): IsoDate | null => {
	const text = normalize(input)
	if (text === "") {
		return null
	}
	const today = context.today
	const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ]\d{1,2}:\d{2}.*)?$/u.exec(text)
	if (iso !== null) {
		return isoOf(Number(iso[1]), Number(iso[2]), Number(iso[3]))
	}
	if (today !== undefined) {
		const relative = parseRelative(text, today, context.firstDay ?? firstDayOfWeek(context.locale))
		if (relative !== null) {
			return relative
		}
	}
	const year = today === undefined ? null : partsOf(today)!.year
	const numeric = /^(\d{1,4})[/.\- ](\d{1,2})(?:[/.\- ](\d{1,4}))?\.?$/u.exec(text)
	if (numeric !== null) {
		const { order } = dateLayout(context.locale)
		const values = [numeric[1]!, numeric[2]!, numeric[3]]
		const fields: Partial<Record<DateSegment, string>> = {}
		// without a year, the two numbers are the locale's month and day, in its order
		const slots = values[2] === undefined ? order.filter((s) => s !== "year") : order
		slots.forEach((slot, i) => {
			if (values[i] !== undefined) {
				fields[slot] = values[i]!
			}
		})
		const y = fields.year === undefined ? year : fullYear(fields.year)
		if (y === null || fields.month === undefined || fields.day === undefined) {
			return null
		}
		return isoOf(y, Number(fields.month), Number(fields.day))
	}
	// a month name with a day and maybe a year, in either order: "mar 5 2026", "5 march, 2026"
	const words = text
		.replaceAll(",", " ")
		.replaceAll(/(\d)(st|nd|rd|th)\b/gu, "$1")
		.split(" ")
		.filter((w) => w !== "" && w !== "of" && w !== "de")
	const named = words
		.flatMap((w, i) => (/\d/u.test(w) ? [] : [{ i, month: monthOfWord(w, context.locale) }]))
		.find((m) => m.month !== null)
	if (named !== undefined && named.month !== null) {
		const numbers = words
			.filter((w, i) => i !== named.i && /^\d{1,4}\.?$/u.test(w))
			.map((w) => w.replace(".", ""))
		const extra = words.filter((w, i) => i !== named.i && !/^\d{1,4}\.?$/u.test(w))
		if (extra.some((w) => weekdayOfWord(w) === null)) {
			return null
		}
		const dayText = numbers.find((n) => n.length <= 2)
		const yearText = numbers.find((n) => n !== dayText)
		const y = yearText === undefined ? year : fullYear(yearText)
		if (dayText === undefined || y === null) {
			return null
		}
		return isoOf(y, named.month, Number(dayText))
	}
	return null
}

/**
 * The time a person typed, or null: "21:30", "9:30 pm", "930p", "9p", "0930", "2130", "9.30", "noon",
 * "midnight". A bare hour is on the hour; 1–11 without AM or PM is read as typed (24-hour).
 */
export const parseTime = (input: string): IsoTime | null => {
	const text = normalize(input).replaceAll(" ", "").replaceAll(" ", "")
	if (text === "") {
		return null
	}
	if (text === "noon" || text === "midday") {
		return "12:00"
	}
	if (text === "midnight") {
		return "00:00"
	}
	const match = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?:h)?(a|am|a\.m\.|p|pm|p\.m\.|vorm|nachm)?\.?$/u.exec(
		text,
	)
	if (match === null) {
		const packed = /^(\d{3,4})(a|am|p|pm)?$/u.exec(text)
		if (packed === null) {
			return null
		}
		const digits = packed[1]!.padStart(4, "0")
		return withPeriod(Number(digits.slice(0, 2)), Number(digits.slice(2)), packed[2])
	}
	return withPeriod(Number(match[1]), match[2] === undefined ? 0 : Number(match[2]), match[3])
}

const withPeriod = (hour: number, minute: number, period: string | undefined): IsoTime | null => {
	if (period === undefined) {
		return isoTimeOf(hour, minute)
	}
	if (hour < 1 || hour > 12) {
		return null
	}
	const pm = period.startsWith("p") || period === "nachm"
	return isoTimeOf((hour % 12) + (pm ? 12 : 0), minute)
}

/**
 * A day and an optional time from one phrase: "tomorrow 3pm", "next fri at 9:30", "Mar 5 14:00",
 * "2026-03-05T14:00". The time is null when the phrase names only a day.
 */
export const parseDateTime = (
	input: string,
	context: ParseContext = {},
): { readonly date: IsoDate; readonly time: IsoTime | null } | null => {
	const text = normalize(input)
	const iso = /^(\d{4}-\d{2}-\d{2})[t ](\d{2}:\d{2})/u.exec(text)
	if (iso !== null && isIsoDate(iso[1]) && isIsoTime(iso[2])) {
		return { date: iso[1], time: iso[2] }
	}
	const whole = parseDate(text, context)
	if (whole !== null) {
		return { date: whole, time: null }
	}
	const words = text.split(" ")
	// the time is the last word or two ("3 pm"), after an optional "at"
	for (const take of [2, 1]) {
		if (words.length <= take) {
			continue
		}
		const time = parseTime(words.slice(-take).join(" "))
		if (time === null) {
			continue
		}
		const rest = words
			.slice(0, -take)
			.filter((w, i, all) => !(w === "at" && i === all.length - 1))
			.join(" ")
			.replace(/,$/u, "")
		const date = parseDate(rest, context)
		if (date !== null) {
			return { date, time }
		}
	}
	// or the first word or two: "3pm tomorrow"
	for (const take of [2, 1]) {
		if (words.length <= take) {
			continue
		}
		const time = parseTime(words.slice(0, take).join(" "))
		if (time === null) {
			continue
		}
		const date = parseDate(words.slice(take).join(" ").replace(/^on /u, ""), context)
		if (date !== null) {
			return { date, time }
		}
	}
	if (context.today !== undefined) {
		const time = parseTime(text.replace(/^at /u, ""))
		if (time !== null && !/^\d{1,2}$/u.test(text)) {
			return { date: context.today, time }
		}
	}
	return null
}

// ── Ranges ───────────────────────────────────────────────────────────────────────────────────────

export const RangePresetId = /* @__PURE__ */ Schema.Literals([
	"today",
	"last-7",
	"last-30",
	"this-month",
	"last-month",
	"this-quarter",
	"last-quarter",
])
export type RangePresetId = typeof RangePresetId.Type

export interface RangePreset {
	readonly id: RangePresetId
	readonly label: string
	readonly range: DateRange
}

/** The usual ranges a report offers, ending today. */
export const rangePresets = (today: IsoDate): ReadonlyArray<RangePreset> => {
	const lastMonth = addMonths(startOfMonth(today), -1)
	const lastQuarter = addMonths(startOfQuarter(today), -3)
	return [
		{ id: "today", label: "Today", range: { start: today, end: today } },
		{ id: "last-7", label: "Last 7 days", range: { start: addDays(today, -6), end: today } },
		{ id: "last-30", label: "Last 30 days", range: { start: addDays(today, -29), end: today } },
		{ id: "this-month", label: "This month", range: { start: startOfMonth(today), end: today } },
		{
			id: "last-month",
			label: "Last month",
			range: { start: lastMonth, end: endOfMonth(lastMonth) },
		},
		{
			id: "this-quarter",
			label: "This quarter",
			range: { start: startOfQuarter(today), end: today },
		},
		{
			id: "last-quarter",
			label: "Last quarter",
			range: { start: lastQuarter, end: endOfQuarter(lastQuarter) },
		},
	]
}

/** The preset a range matches, if any. */
export const presetOf = (range: DateRange | null, today: IsoDate): RangePreset | undefined =>
	range === null
		? undefined
		: rangePresets(today).find((p) => p.range.start === range.start && p.range.end === range.end)

/**
 * The period to compare a range with: the one just before it, as long. Whole months compare with
 * the month before, and a month so far with the same days of the month before.
 */
export const previousPeriod = (range: DateRange): DateRange => {
	const start = partsOf(range.start)!
	if (start.day === 1) {
		const priorStart = addMonths(range.start, -1)
		if (range.end === endOfMonth(range.end) && startOfMonth(range.end) === range.start) {
			return { start: priorStart, end: endOfMonth(priorStart) }
		}
		const months =
			(partsOf(range.end)!.year - start.year) * 12 + partsOf(range.end)!.month - start.month
		if (months === 0) {
			return { start: priorStart, end: minDate(addMonths(range.end, -1), endOfMonth(priorStart)) }
		}
	}
	const length = daysBetween(range)
	return { start: addDays(range.start, -length), end: addDays(range.start, -1) }
}

// ── Time zones ───────────────────────────────────────────────────────────────────────────────────

/** Every IANA zone this browser knows, or a short list where it can't say. */
export const timeZoneIds = (): ReadonlyArray<TimeZoneId> => {
	const all =
		(Intl as { supportedValuesOf?: (key: string) => ReadonlyArray<string> }).supportedValuesOf?.(
			"timeZone",
		) ?? []
	const list =
		all.length > 0
			? all
			: [
					"America/Los_Angeles",
					"America/New_York",
					"Europe/London",
					"Europe/Berlin",
					"Asia/Kolkata",
					"Asia/Tokyo",
					"Australia/Sydney",
				]
	return list.includes("UTC") ? list : [...list, "UTC"]
}

/** The zone is one Intl can format in. */
export const isTimeZone = (zone: string) => {
	try {
		formatter("en-US", { timeZone: zone })
		return true
	} catch {
		return false
	}
}

/** Minutes the zone is ahead of UTC at the instant: 60 for Berlin in winter, -300 for New York. */
export const zoneOffset = (zone: TimeZoneId, epochMillis: number) => {
	const name =
		formatter("en-US", { timeZone: zone, timeZoneName: "longOffset" })
			.formatToParts(epochMillis)
			.find((p) => p.type === "timeZoneName")?.value ?? "GMT"
	const m = /GMT([+-−])(\d{1,2})(?::?(\d{2}))?/u.exec(name)
	if (m === null) {
		return 0
	}
	return (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3] ?? 0))
}

/** "UTC+5:30", "UTC−3", "UTC". */
export const formatOffset = (minutes: number) => {
	if (minutes === 0) {
		return "UTC"
	}
	const abs = Math.abs(minutes)
	const hours = Math.floor(abs / 60)
	const rest = abs % 60
	return `UTC${minutes > 0 ? "+" : "−"}${hours}${rest === 0 ? "" : `:${pad(rest)}`}`
}

// Zones some browsers still list by an older name of their city
const renamed: Readonly<Record<string, string>> = {
	Calcutta: "Kolkata",
	Saigon: "Ho Chi Minh City",
	Kiev: "Kyiv",
	Rangoon: "Yangon",
	Katmandu: "Kathmandu",
	"Ulan Bator": "Ulaanbaatar",
	Godthab: "Nuuk",
}

/** A zone's city and region as people say them: "America/Argentina/Buenos_Aires" → Buenos Aires, Argentina. */
export const zoneCity = (zone: TimeZoneId) => {
	const parts = zone.split("/")
	const last = (parts.at(-1) ?? zone).replaceAll("_", " ")
	const city = renamed[last] ?? last
	// the continent says little ("America"); a state or country inside it says more ("Indiana", "Argentina")
	const region = parts.length > 2 ? parts.at(-2)!.replaceAll("_", " ") : ""
	return { city, region }
}

/** The zone's long name in the locale at the instant: "Central European Standard Time". */
export const zoneName = (
	zone: TimeZoneId,
	epochMillis: number,
	locale?: string,
	style: "long" | "short" | "shortGeneric" | "longGeneric" = "longGeneric",
) =>
	formatter(locale, { timeZone: zone, timeZoneName: style })
		.formatToParts(epochMillis)
		.find((p) => p.type === "timeZoneName")?.value ?? zone

/** Milliseconds since 1970 of an ISO instant, or null. */
export const instantMillis = (iso: string | null | undefined): number | null => {
	if (iso === null || iso === undefined) {
		return null
	}
	const m =
		/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/u.exec(
			iso,
		)
	if (m === null) {
		return null
	}
	const day = isoOf(Number(m[1]), Number(m[2]), Number(m[3]))
	if (day === null) {
		return null
	}
	const offset =
		m[8] === undefined || m[8] === "Z"
			? 0
			: (m[8].startsWith("-") ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(-2)))
	return (
		utcMillis(day) +
		((Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0) - offset) * 60 + Number(m[6] ?? 0)) * 1000 +
		Number((m[7] ?? "0").padEnd(3, "0"))
	)
}

/** The ISO instant, "2026-12-04T08:30:00.000Z". */
export const isoInstant = (epochMillis: number) => {
	const day = Math.floor(epochMillis / 86_400_000)
	const ms = epochMillis - day * 86_400_000
	const seconds = Math.floor(ms / 1000)
	return `${fromEpochDay(day)}T${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}.${pad(ms % 1000, 3)}Z`
}

/** The wall-clock day and time in `zone` at the instant. */
export const wallTime = (
	epochMillis: number,
	zone: TimeZoneId,
): { readonly date: IsoDate; readonly time: IsoTime } => {
	const local = epochMillis + zoneOffset(zone, epochMillis) * 60_000
	const day = Math.floor(local / 86_400_000)
	const minutes = Math.floor((local - day * 86_400_000) / 60_000)
	return { date: fromEpochDay(day), time: timeOfMinutes(minutes) }
}

/**
 * The instant a wall-clock time names in `zone`. A time the clocks skip (2:30 on the spring-forward
 * night) moves forward by the gap, and a time that happens twice (1:30 on the fall-back night) is
 * the first of the two; `gap` and `repeated` say which happened so the form can tell the person.
 */
export const zonedInstant = (
	date: IsoDate,
	time: IsoTime,
	zone: TimeZoneId,
): { readonly epochMillis: number; readonly gap: boolean; readonly repeated: boolean } => {
	const wall = utcMillis(date) + minutesOf(time) * 60_000
	const before = zoneOffset(zone, wall - 86_400_000 / 2)
	const after = zoneOffset(zone, wall + 86_400_000 / 2)
	const candidates = [...new Set([before, after])].flatMap((offset) => {
		const t = wall - offset * 60_000
		const back = wallTime(t, zone)
		return back.date === date && back.time === time ? [t] : []
	})
	if (candidates.length === 0) {
		// in the gap: the clocks jumped from `before` to `after`, so the same instant as the earlier offset
		return { epochMillis: wall - before * 60_000, gap: true, repeated: false }
	}
	return { epochMillis: Math.min(...candidates), gap: false, repeated: candidates.length > 1 }
}

export interface ZoneOption {
	readonly zone: TimeZoneId
	readonly city: string
	readonly region: string
	readonly offset: number
	/** "UTC+1" */
	readonly offsetLabel: string
	/** "Central European Time" */
	readonly name: string
	/** "CET", or "GMT+1" where the locale has no abbreviation */
	readonly abbreviation: string
}

const zoneOptions = new Map<string, ReadonlyArray<ZoneOption>>()

/** Every zone, described at the instant (offsets change with daylight saving), west to east. */
export const describeZones = (epochMillis: number, locale?: string): ReadonlyArray<ZoneOption> => {
	// offsets only change at whole hours, so the hour is enough of a key
	const key = `${Math.floor(epochMillis / 3_600_000)}|${locale ?? ""}`
	const cached = zoneOptions.get(key)
	if (cached !== undefined) {
		return cached
	}
	const options = timeZoneIds()
		.map((zone): ZoneOption => {
			const offset = zoneOffset(zone, epochMillis)
			return {
				zone,
				...zoneCity(zone),
				offset,
				offsetLabel: formatOffset(offset),
				name: zoneName(zone, epochMillis, locale),
				abbreviation: zoneName(zone, epochMillis, "en-US", "short"),
			}
		})
		.sort((a, b) => a.offset - b.offset || a.city.localeCompare(b.city))
	zoneOptions.set(key, options)
	return options
}

/** One zone's description at the instant. */
export const describeZone = (
	zone: TimeZoneId,
	epochMillis: number,
	locale?: string,
): ZoneOption => {
	const offset = zoneOffset(zone, epochMillis)
	return {
		zone,
		...zoneCity(zone),
		offset,
		offsetLabel: formatOffset(offset),
		name: zoneName(zone, epochMillis, locale),
		abbreviation: zoneName(zone, epochMillis, "en-US", "short"),
	}
}

/**
 * The zones that match what a person typed: a city ("berlin", "new york"), a region, a zone name
 * ("pacific"), an abbreviation ("CET", "PST") or an offset ("+5:30", "utc-3", "gmt+1"). Closer
 * matches first: a city that starts with the text, then a word that does, then the rest.
 */
export const searchZones = (
	options: ReadonlyArray<ZoneOption>,
	query: string,
): ReadonlyArray<ZoneOption> => {
	const q = strip(normalize(query)).replaceAll("_", " ")
	if (q === "") {
		return options
	}
	const offset = /^(?:utc|gmt)?\s?([+\-−])\s?(\d{1,2})(?::?(\d{2}))?$/u.exec(q)
	if (offset !== null) {
		const minutes = (offset[1] === "+" ? 1 : -1) * (Number(offset[2]) * 60 + Number(offset[3] ?? 0))
		return options.filter((o) => o.offset === minutes)
	}
	if (q === "utc" || q === "gmt") {
		return options.filter((o) => o.offset === 0)
	}
	const scored = options.flatMap((o) => {
		const city = strip(o.city.toLocaleLowerCase())
		const fields = [
			city,
			strip(o.region.toLocaleLowerCase()),
			strip(o.name.toLocaleLowerCase()),
			o.abbreviation.toLocaleLowerCase(),
			o.zone.toLocaleLowerCase().replaceAll("_", " "),
		]
		const score = city.startsWith(q)
			? 0
			: o.abbreviation.toLocaleLowerCase() === q
				? 1
				: fields.some((f) => f.split(/[\s/]/u).some((w) => w.startsWith(q)))
					? 2
					: fields.some((f) => f.includes(q))
						? 3
						: -1
		return score === -1 ? [] : [{ o, score }]
	})
	return scored.sort((a, b) => a.score - b.score).map(({ o }) => o)
}

/** The days of `month` in weeks starting on `first`, with null before the 1st and after the last. */
export const weeksOf = (
	month: IsoDate,
	first: number,
): ReadonlyArray<ReadonlyArray<IsoDate | null>> => {
	const { year, month: m } = partsOf(month)!
	const start = startOfWeek(month, first)
	const last = addDays(month, daysInMonth(year, m) - 1)
	const weeks: Array<Array<IsoDate | null>> = []
	for (let day = start; day <= last; day = addDays(day, 7)) {
		weeks.push(
			Array.from({ length: 7 }, (_, i) => {
				const d = addDays(day, i)
				return d < month || d > last ? null : d
			}),
		)
	}
	return weeks
}
