import { Schema } from "effect"

// What a chart draws, as Schemas: series of points, the formats values and dates read in, and what
// a chart reports back. Charts take these as props and never copy them into their own state.

/** A point's position along the x axis: a category name, or a time in epoch milliseconds or ISO. */
export const ChartX = /* @__PURE__ */ Schema.Union([Schema.String, Schema.Number]).annotate({
	description:
		'A category ("Pro"), or a time as epoch milliseconds or an ISO date when the x axis is time.',
})
export type ChartX = typeof ChartX.Type

export const ChartPoint = /* @__PURE__ */ Schema.Struct({
	x: ChartX,
	/** null: no reading here, so a line breaks instead of dropping to zero */
	y: Schema.NullOr(Schema.Number),
})
export type ChartPoint = typeof ChartPoint.Type

/** One of the eight categorical colors, in their fixed order. */
export const ChartColor = /* @__PURE__ */ Schema.Literals([
	1,
	2,
	3,
	4,
	5,
	6,
	7,
	8,
	"quiet",
]).annotate({
	description: 'A palette slot, 1–8 in its fixed order, or "quiet" for a series set back.',
})
export type ChartColor = typeof ChartColor.Type

/** How values read: in tooltips, the table and the y axis. */
export const ChartFormat = /* @__PURE__ */ Schema.Struct({
	style: Schema.Literals(["number", "compact", "currency", "percent", "unit"]),
	/** ISO 4217 code for `currency`: "USD" */
	currency: Schema.optional(Schema.String),
	/** a unit Intl knows, for `unit`: "millisecond", "gigabyte", "hour" */
	unit: Schema.optional(Schema.String),
	/** fraction digits; numbers keep up to 1 and currency follows the currency's own */
	digits: Schema.optional(Schema.Number),
})
export type ChartFormat = typeof ChartFormat.Type

export const ChartSeries = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	points: Schema.Array(ChartPoint),
	/** a palette slot; by default the series' place in the list, so hiding one never repaints the rest */
	color: Schema.optional(ChartColor),
	/** dashed: a comparison period or a forecast */
	line: Schema.optional(Schema.Literals(["solid", "dashed"])),
	/** in a combo chart, how this series draws */
	mark: Schema.optional(Schema.Literals(["bar", "line"])),
	/** in a combo chart, the axis it reads against: the start (left) or the end (right) */
	axis: Schema.optional(Schema.Literals(["start", "end"])),
	/** its own value format, when it differs from the chart's */
	format: Schema.optional(ChartFormat),
})
export type ChartSeries = typeof ChartSeries.Type

/** What the x axis holds. */
export const ChartXAxis = /* @__PURE__ */ Schema.Struct({
	kind: Schema.Literals(["category", "time"]),
	/** how time labels read; picked from the span when left out */
	unit: Schema.optional(Schema.Literals(["hour", "day", "week", "month", "quarter", "year"])),
	/** the axis title, read by screen readers and shown in the table header */
	label: Schema.optional(Schema.String),
})
export type ChartXAxis = typeof ChartXAxis.Type

/** What a chart shows instead of data: still loading, failed, or nothing to show. */
export const ChartStatus = /* @__PURE__ */ Schema.Literals([
	"ready",
	"loading",
	"refreshing",
	"error",
]).annotate({
	description:
		"ready: draw the data. loading: the first load, a quiet placeholder. refreshing: keep the last data, dimmed. error: say what failed and offer Retry.",
})
export type ChartStatus = typeof ChartStatus.Type

/** One slice, ring, stage or cell: a label and a value. */
export const ChartDatum = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	value: Schema.Number,
	color: Schema.optional(ChartColor),
})
export type ChartDatum = typeof ChartDatum.Type

/** A day's value for a calendar heatmap. */
export const ChartDay = /* @__PURE__ */ Schema.Struct({
	/** "2026-11-30" */
	date: Schema.String,
	value: Schema.Number,
})
export type ChartDay = typeof ChartDay.Type

/** Each row's bar length, from 0 to 1, against the largest value. */
export const barShares = (values: ReadonlyArray<number>): ReadonlyArray<number> => {
	const max = Math.max(0, ...values)
	return values.map((v) => (max <= 0 ? 0 : Math.max(0, v) / max))
}

/** A row's share of the total, as a percent: "38%", or "4.5%" under a tenth. */
export const sharePercent = (n: number, locale?: string) =>
	new Intl.NumberFormat(locale, {
		style: "percent",
		maximumFractionDigits: n < 0.1 ? 1 : 0,
	}).format(n)

/** A stat's change against a period, as the browser's Stat and the phone's StatTile take it. */
export interface StatChange {
	/** the change: a fraction for `percent` (0.084 is 8.4%), or an amount in the stat's own format */
	readonly value: number
	/** what it's compared with: "vs October", "vs last week" */
	readonly period: string
	/** `percent` (the default) or `absolute`, in the stat's own format */
	readonly as?: "percent" | "absolute" | undefined
}

/** One day's numbers on a burn chart, as of the end of that day. */
export interface BurnDay {
	/** ISO date: "2026-11-23". */
	readonly date: string
	/** Everything planned in by then. */
	readonly scope: number
	readonly completed: number
	/** Started or in progress, done included: drawn as its own line when given. */
	readonly started?: number
}
