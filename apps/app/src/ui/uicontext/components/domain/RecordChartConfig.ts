import { Schema } from "effect"

// A record chart's settings, as a view saves them (`View.chart`). The computing is in RecordChart.ts.

export const RecordChartKind = /* @__PURE__ */ Schema.Literals([
	"bar",
	"hbar",
	"line",
	"donut",
	"number",
])
export type RecordChartKind = typeof RecordChartKind.Type

export const ChartAggregate = /* @__PURE__ */ Schema.Literals([
	"count",
	"count_values",
	"count_unique",
	"sum",
	"average",
	"median",
	"min",
	"max",
	"range",
])
export type ChartAggregate = typeof ChartAggregate.Type

export const DateBucket = /* @__PURE__ */ Schema.Literals(["day", "week", "month", "year"])
export type DateBucket = typeof DateBucket.Type

export const RecordChartSort = /* @__PURE__ */ Schema.Literals([
	"natural",
	"reversed",
	"value-desc",
	"value-asc",
])
export type RecordChartSort = typeof RecordChartSort.Type

/** A chart's settings. Property keys name the records' own properties; null means none. */
export const RecordChartConfig = /* @__PURE__ */ Schema.Struct({
	kind: RecordChartKind,
	/** the x axis, or the donut's slices */
	groupBy: Schema.NullOr(Schema.String),
	/** how dates group; month by default */
	bucket: Schema.optional(DateBucket),
	/** a second property that splits each bar or line into up to eight series; not for a donut or a number */
	stackBy: Schema.optional(Schema.NullOr(Schema.String)),
	aggregate: ChartAggregate,
	/** the property the aggregate reads; counting all records needs none */
	field: Schema.optional(Schema.NullOr(Schema.String)),
	sort: Schema.optional(RecordChartSort),
	/** leaves out the records with no value */
	hideEmpty: Schema.optional(Schema.Boolean),
})
export type RecordChartConfig = typeof RecordChartConfig.Type
