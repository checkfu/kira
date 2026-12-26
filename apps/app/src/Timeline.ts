import { Schema } from "effect"
import type { Day } from "@kira/board/Values"
import { dayFromIso, dayToIso } from "./Dates.ts"
import {
	addDays,
	IsoDate,
	addMonths,
	epochDay,
	formatDate,
	startOfMonth,
	startOfQuarter,
	startOfWeek,
} from "./ui/uicontext/components/dates/DateMath.ts"

// Where things stand on a timeline, worked out from days alone: the stretch of days a zoom shows,
// and each project's bar and marks in it, in pixels from the stretch's first day. A day is always the
// same number of pixels wide in one zoom, so a drag of so many pixels is so many days.

export const ZOOMS = ["week", "month", "quarter"] as const
export const Zoom = Schema.Literals(ZOOMS)
export type Zoom = typeof Zoom.Type

/** How wide a day is, and how many weeks, months or quarters are shown. */
const SCALE = {
	week: { day: 14, shown: 16 },
	month: { day: 5, shown: 12 },
	quarter: { day: 1.6, shown: 12 },
} as const satisfies Record<Zoom, { readonly day: number; readonly shown: number }>

/** Weeks run Monday to Sunday, as on the issues' calendar. */
const MONDAY = 1

const unitOf = (zoom: Zoom, day: IsoDate): IsoDate =>
	zoom === "week"
		? startOfWeek(day, MONDAY)
		: zoom === "month"
			? startOfMonth(day)
			: startOfQuarter(day)

/** The start of the unit so many after (or before) the one that starts on this day. */
const unitAfter = (zoom: Zoom, start: IsoDate, by: number): IsoDate =>
	zoom === "week" ? addDays(start, by * 7) : addMonths(start, by * (zoom === "month" ? 1 : 3))

export interface Tick {
	readonly day: IsoDate
	readonly at: number
	readonly width: number
	readonly label: string
}

/** The days on show: from the first up to `end`, which is the day after the last. */
export const Track = Schema.Struct({
	zoom: Zoom,
	from: IsoDate,
	end: IsoDate,
	width: Schema.Finite,
})
export type Track = typeof Track.Type

export interface Span extends Track {
	readonly ticks: ReadonlyArray<Tick>
}

const labelOf = (zoom: Zoom, day: IsoDate, first: boolean, locale?: string): string => {
	const newYear = first || day.slice(5, 7) === "01"
	if (zoom === "week") {
		return formatDate(day, locale, { month: "short", day: "numeric" })
	}
	if (zoom === "month") {
		return formatDate(day, locale, { month: "short", ...(newYear ? { year: "numeric" } : {}) })
	}
	return `Q${Math.ceil(Number(day.slice(5, 7)) / 3)} ${day.slice(0, 4)}`
}

/** How many pixels a day is from the start of the stretch. */
export const placeOf = (span: Pick<Span, "zoom" | "from">, day: IsoDate): number =>
	(epochDay(day) - epochDay(span.from)) * SCALE[span.zoom].day

/**
 * The stretch a zoom shows: it starts one unit before today's, `moved` units later or earlier.
 */
export const spanOf = (zoom: Zoom, today: IsoDate, moved = 0, locale?: string): Span => {
	const from = unitAfter(zoom, unitOf(zoom, today), moved - 1)
	const { shown } = SCALE[zoom]
	const end = unitAfter(zoom, from, shown)
	const at = { zoom, from }
	return {
		...at,
		end,
		width: placeOf(at, end),
		ticks: Array.from({ length: shown }, (_, index) => {
			const day = unitAfter(zoom, from, index)
			const place = placeOf(at, day)
			return {
				day,
				at: place,
				width: placeOf(at, unitAfter(zoom, from, index + 1)) - place,
				label: labelOf(zoom, day, index === 0, locale),
			}
		}),
	}
}

/** How far Earlier and Later move: half of what is shown. */
export const stepOf = (zoom: Zoom): number => SCALE[zoom].shown / 2

/** The whole days a drag of so many pixels comes to. */
export const daysIn = (zoom: Zoom, pixels: number): number => Math.round(pixels / SCALE[zoom].day)

export const End = Schema.Literals(["start", "target"])
export type End = typeof End.Type

export interface Dated {
	readonly start: Day | null
	readonly target: Day | null
}

/** A handle stops at the other date or the last visible day, whichever comes first. */
export const limitsOf = (span: Track, dates: Dated, end: End) => {
	const other = dayToIso(end === "start" ? dates.target : dates.start)
	const first = epochDay(span.from)
	const last = epochDay(span.end) - 1
	return {
		min: end === "target" && other !== null ? Math.max(first, epochDay(other)) : first,
		max: end === "start" && other !== null ? Math.min(last, epochDay(other)) : last,
	}
}

/** Where a project is on the stretch. */
export type Shape =
	/** from start to the end of its target day; an end that is off the stretch is cut there */
	| {
			readonly _tag: "Bar"
			readonly at: number
			readonly width: number
			readonly cutStart: boolean
			readonly cutEnd: boolean
	  }
	/** it has one date, and this is it */
	| { readonly _tag: "Point"; readonly at: number; readonly end: End }
	/** its dates are all before the stretch, or all after */
	| { readonly _tag: "Off"; readonly side: "before" | "after" }
	| { readonly _tag: "Undated" }

export const shapeOf = (span: Track, { start, target }: Dated): Shape => {
	const from = dayToIso(start)
	const to = dayToIso(target)
	const first = from ?? to
	const last = to ?? from
	if (first === null || last === null) {
		return { _tag: "Undated" }
	}
	if (last < span.from) {
		return { _tag: "Off", side: "before" }
	}
	if (first >= span.end) {
		return { _tag: "Off", side: "after" }
	}
	if (from === null || to === null) {
		return { _tag: "Point", at: placeOf(span, first), end: from === null ? "target" : "start" }
	}
	const at = Math.max(0, placeOf(span, from))
	const stop = Math.min(span.width, placeOf(span, addDays(to, 1)))
	return {
		_tag: "Bar",
		at,
		// dates kept the wrong way round still leave something to take hold of
		width: Math.max(SCALE[span.zoom].day, stop - at),
		cutStart: from < span.from,
		cutEnd: to >= span.end,
	}
}

/** Where a day's mark goes on the stretch; null when the day is off it, or there is none. */
export const markOf = (span: Track, day: Day | null): number | null => {
	const iso = dayToIso(day)
	return iso === null || iso < span.from || iso >= span.end ? null : placeOf(span, iso)
}

/** A project's dates with one end moved so many days, never past the other end. */
export const moved = (dates: Dated, end: End, days: number): Dated => {
	const was = dayToIso(dates[end])
	if (was === null) {
		return dates
	}
	const to = addDays(was, days)
	const other = dayToIso(dates[end === "start" ? "target" : "start"])
	const kept =
		other === null ? to : end === "start" ? (to > other ? other : to) : to < other ? other : to
	return { ...dates, [end]: dayFromIso(kept) }
}
