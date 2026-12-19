import { Schema } from "effect"
import {
	daysInMonth,
	dateLayout,
	isoOf,
	isoTimeOf,
	partsOf,
	periodFirst,
	timePartsOf,
	uses12Hour,
} from "./DateMath.ts"
import type { IsoDate } from "./DateMath.ts"

// The parts of a segmented date or time field: month, day and year, or hour, minute and AM/PM, in
// the locale's order. A person types digits into a part, steps it with the arrow keys or clears it.
// These are the pure rules; SegmentField draws them.

export const SegmentKind = Schema.Literals(["year", "month", "day", "hour", "minute", "period"])
export type SegmentKind = typeof SegmentKind.Type

export type FieldKind = "date" | "time"

export type Segment =
	| { readonly kind: SegmentKind }
	| { readonly kind: "literal"; readonly text: string }

/** What the parts hold while someone edits: null for a part not filled in yet. */
export const Draft = Schema.Struct({
	year: Schema.NullOr(Schema.Int),
	month: Schema.NullOr(Schema.Int),
	day: Schema.NullOr(Schema.Int),
	/** 0–23, or 1–12 on a 12-hour clock */
	hour: Schema.NullOr(Schema.Int),
	minute: Schema.NullOr(Schema.Int),
	/** 0 for AM, 1 for PM, on a 12-hour clock */
	period: Schema.NullOr(Schema.Int),
})
export type Draft = typeof Draft.Type

export const emptyDraft: Draft = {
	year: null,
	month: null,
	day: null,
	hour: null,
	minute: null,
	period: null,
}

/** The parts of a date or a time in the locale's order, with the marks between them. */
export const segmentsOf = (
	kind: FieldKind,
	locale?: string,
	hour12 = uses12Hour(locale),
): ReadonlyArray<Segment> => {
	if (kind === "date") {
		const { order, separator } = dateLayout(locale)
		return order.flatMap((part, i): ReadonlyArray<Segment> =>
			i === 0 ? [{ kind: part }] : [{ kind: "literal", text: separator }, { kind: part }],
		)
	}
	const time: ReadonlyArray<Segment> = [
		{ kind: "hour" },
		{ kind: "literal", text: ":" },
		{ kind: "minute" },
	]
	if (!hour12) {
		return time
	}
	return periodFirst(locale)
		? [{ kind: "period" }, { kind: "literal", text: " " }, ...time]
		: [...time, { kind: "literal", text: " " }, { kind: "period" }]
}

export const editable = (segments: ReadonlyArray<Segment>): ReadonlyArray<SegmentKind> =>
	segments.flatMap((s) => (s.kind === "literal" ? [] : [s.kind]))

/** The parts of a value, or empty parts for null. */
export const draftOf = (
	kind: FieldKind,
	value: string | null | undefined,
	hour12 = false,
): Draft => {
	if (kind === "date") {
		const parts = partsOf(value)
		return parts === null ? emptyDraft : { ...emptyDraft, ...parts }
	}
	const time = timePartsOf(value)
	if (time === null) {
		return emptyDraft
	}
	return hour12
		? {
				...emptyDraft,
				hour: time.hour % 12 === 0 ? 12 : time.hour % 12,
				minute: time.minute,
				period: time.hour >= 12 ? 1 : 0,
			}
		: { ...emptyDraft, hour: time.hour, minute: time.minute }
}

/** The value the parts make, or null while one is missing or the day doesn't exist (Feb 30). */
export const valueOf = (kind: FieldKind, draft: Draft, hour12 = false): string | null => {
	if (kind === "date") {
		return draft.year === null || draft.month === null || draft.day === null || draft.year < 1000
			? null
			: isoOf(draft.year, draft.month, draft.day)
	}
	if (draft.hour === null || draft.minute === null) {
		return null
	}
	if (!hour12) {
		return isoTimeOf(draft.hour, draft.minute)
	}
	if (draft.period === null) {
		return null
	}
	return isoTimeOf((draft.hour % 12) + (draft.period === 1 ? 12 : 0), draft.minute)
}

export const filled = (kinds: ReadonlyArray<SegmentKind>, draft: Draft) =>
	kinds.filter((k) => draft[k] !== null).length

/** The least and most a part of a date may be. */
interface SegmentBounds {
	readonly min: number
	readonly max: number
}

/** The lowest and highest a part takes. */
export const bounds = (kind: SegmentKind, draft: Draft, hour12: boolean): SegmentBounds => {
	switch (kind) {
		case "year":
			return { min: 1, max: 9999 }
		case "month":
			return { min: 1, max: 12 }
		// a leap year until the year says otherwise, so Feb 29 can be typed before the year
		case "day":
			return {
				min: 1,
				max: draft.month === null ? 31 : daysInMonth(draft.year ?? 2000, draft.month),
			}
		case "hour":
			return hour12 ? { min: 1, max: 12 } : { min: 0, max: 23 }
		case "minute":
			return { min: 0, max: 59 }
		case "period":
			return { min: 0, max: 1 }
	}
}

const width = (kind: SegmentKind) => (kind === "year" ? 4 : 2)

export interface TypeResult {
	readonly draft: Draft
	/** the digits typed into the part so far, shown while it may take more */
	readonly buffer: string
	/** the part is done: move on to the next */
	readonly advance: boolean
}

/**
 * One digit typed into a part. The part moves on once no further digit could fit: "3" in a month
 * is March at once, "1" waits for a possible 10–12. On a 12-hour clock, 13 to 23 read as PM.
 */
export const type = (
	draft: Draft,
	kind: SegmentKind,
	buffer: string,
	digit: string,
	options: { readonly hour12: boolean },
): TypeResult => {
	if (kind === "period" || !/^\d$/u.test(digit)) {
		return { draft, buffer, advance: false }
	}
	// a day typed before its month can be up to 31, and a 12-hour clock's hour up to 23 (read as PM)
	const max =
		kind === "day"
			? 31
			: kind === "hour" && options.hour12
				? 23
				: bounds(kind, draft, options.hour12).max
	let next = buffer.length >= width(kind) ? digit : buffer + digit
	let n = Number(next)
	if (kind === "hour" && options.hour12 && next.length === 2 && n > 12 && n <= 23) {
		return { draft: { ...draft, hour: n - 12, period: 1 }, buffer: "", advance: true }
	}
	if (kind === "hour" && options.hour12 && next.length === 2 && n === 0) {
		return { draft: { ...draft, hour: 12, period: 0 }, buffer: "", advance: true }
	}
	if (n > max) {
		next = digit
		n = Number(digit)
	}
	// "0" is the start of a number, not a value, except for minutes and a 24-hour clock's hour
	const zeroOk = kind === "minute" || (kind === "hour" && !options.hour12)
	const value = n === 0 && !zeroOk && kind !== "year" ? null : n
	const done = next.length >= width(kind) || (kind !== "year" && n * 10 > max)
	return { draft: { ...draft, [kind]: value }, buffer: done ? "" : next, advance: done }
}

/** A part a person left with fewer digits than it takes: a 2-digit year means this century. */
export const settle = (draft: Draft, kind: SegmentKind, buffer: string): Draft => {
	if (kind !== "year" || buffer === "") {
		return draft
	}
	const n = Number(buffer)
	return { ...draft, year: buffer.length <= 2 ? 2000 + n : n < 1000 ? null : n }
}

/**
 * A part stepped up or down, wrapping around (December up is January), except the year. An empty
 * part starts at today's month, day or year, or at the first hour or minute.
 */
export const step = (
	draft: Draft,
	kind: SegmentKind,
	delta: number,
	options: {
		readonly hour12?: boolean
		readonly today?: IsoDate | undefined
		readonly minuteStep?: number
	},
): Draft => {
	const hour12 = options.hour12 ?? false
	if (kind === "period") {
		return { ...draft, period: draft.period === null ? (delta > 0 ? 0 : 1) : 1 - draft.period }
	}
	const current = draft[kind]
	if (current === null) {
		const today = partsOf(options.today)
		const start =
			today !== null && (kind === "year" || kind === "month" || kind === "day")
				? today[kind]
				: bounds(kind, draft, hour12).min
		return { ...draft, [kind]: start }
	}
	if (kind === "year") {
		return { ...draft, year: Math.min(9999, Math.max(1, current + delta)) }
	}
	const { min, max } = bounds(kind, draft, hour12)
	const size = kind === "minute" ? Math.max(1, options.minuteStep ?? 1) : 1
	const base =
		kind === "minute" && size > 1
			? delta > 0
				? Math.floor(current / size) * size
				: Math.ceil(current / size) * size
			: current
	const moved = base === current || kind !== "minute" ? current + delta * size : base
	const span = max - min + 1
	return { ...draft, [kind]: ((((moved - min) % span) + span) % span) + min }
}

/** The part's text: its value padded, or nothing while empty (the field shows a placeholder). */
export const display = (
	kind: SegmentKind,
	draft: Draft,
	buffer: string,
	periods: readonly [string, string],
): string => {
	if (buffer !== "") {
		return buffer
	}
	const value = draft[kind]
	if (value === null) {
		return ""
	}
	if (kind === "period") {
		return periods[value] ?? ""
	}
	if (kind === "year") {
		return String(value).padStart(4, "0")
	}
	return String(value).padStart(2, "0")
}

/** What an empty field shows for each part of a date, by the language it is written in. */
interface Placeholders {
	readonly [language: string]: Partial<Record<SegmentKind, string>>
}

const placeholders: Placeholders = {
	de: { year: "JJJJ", month: "MM", day: "TT", hour: "––", minute: "––" },
	fr: { year: "aaaa", month: "mm", day: "jj" },
	es: { year: "aaaa", month: "mm", day: "dd" },
	nl: { year: "jjjj", month: "mm", day: "dd" },
}

/** What an empty part shows: "mm", "dd", "yyyy" (in German "TT", "MM", "JJJJ"). */
export const placeholder = (kind: SegmentKind, locale?: string) => {
	const language = ((locale ?? "en").split("-")[0] ?? "").toLowerCase()
	const own = placeholders[language]?.[kind]
	if (own !== undefined) {
		return own
	}
	return { year: "yyyy", month: "mm", day: "dd", hour: "––", minute: "––", period: "AM" }[kind]
}

/** The part's name, for screen readers. */
export const segmentLabel = (kind: SegmentKind) =>
	({
		year: "Year",
		month: "Month",
		day: "Day",
		hour: "Hour",
		minute: "Minute",
		period: "AM or PM",
	})[kind]
