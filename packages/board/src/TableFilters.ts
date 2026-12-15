import { Schema } from "effect"
import type { FieldKind } from "./DataTables.ts"

// What a table's view keeps of its rows: tests on its columns, all of which a row passes. Each has
// an id of its own, so a column may have two (after one day, before another), and one is changed or
// taken off without touching the rest.

export const FilterOp = Schema.Literals([
	"contains",
	"notContains",
	"is",
	"isNot",
	"gt",
	"gte",
	"lt",
	"lte",
	"before",
	"after",
	"hasAny",
	"hasAll",
	"hasNone",
	"isEmpty",
	"isNotEmpty",
])
export type FilterOp = typeof FilterOp.Type

/** The most filters one view has. */
export const FILTERS_A_VIEW = 20

const Words = Schema.String.check(Schema.isMaxLength(200))

const Shape = {
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.-]{1,60}$/u)),
	field: Schema.String,
}
export const ViewFilter = Schema.Struct({
	...Shape,
	op: FilterOp,
	/** words, a number, a day (2026-12-31), or the choices it may be; null for empty and not empty */
	value: Schema.Union([
		Schema.Null,
		Words,
		Schema.Finite,
		Schema.Array(Words).check(Schema.isMaxLength(100)),
	]),
})
export type ViewFilter = typeof ViewFilter.Type

/**
 * A filter as a view holds it, which may be one this build can't apply: asked in a way a newer one
 * knows, or of a column retired since. It holds no row back, and is kept and shown as it is.
 */
export const KeptFilter = Schema.Struct({ ...Shape, op: Schema.String, value: Schema.Json })
export type KeptFilter = typeof KeptFilter.Type

const isViewFilter = Schema.is(ViewFilter)

const EMPTY = ["isEmpty", "isNotEmpty"] as const
const CHOICES = ["is", "isNot", ...EMPTY] as const
const WORDS = ["contains", "notContains", "is", "isNot", ...EMPTY] as const

/** What each kind of column can be asked, the first being what a new filter asks. */
export const FILTER_OPS: Readonly<
	Record<FieldKind, readonly [FilterOp, ...ReadonlyArray<FilterOp>]>
> = {
	text: WORDS,
	number: ["is", "isNot", "gt", "gte", "lt", "lte", ...EMPTY],
	date: ["is", "before", "after", ...EMPTY],
	choice: CHOICES,
	status: CHOICES,
	person: CHOICES,
	link: EMPTY,
	// checked or not: a box not checked holds nothing
	checkbox: ["isNotEmpty", "isEmpty"],
	multi: ["hasAny", "hasAll", "hasNone", ...EMPTY],
	url: WORDS,
	email: WORDS,
	phone: WORDS,
}

/** What a test compares with, by its column's kind: nothing for a link or a checkbox. */
export const FILTER_TAKES: Readonly<
	Record<FieldKind, "words" | "number" | "day" | "choices" | "nothing">
> = {
	text: "words",
	number: "number",
	date: "day",
	choice: "choices",
	status: "choices",
	person: "choices",
	link: "nothing",
	checkbox: "nothing",
	multi: "choices",
	url: "words",
	email: "words",
	phone: "words",
}

/** Whether a test is only of a cell being there: it compares with nothing. */
export const asksEmpty = (op: FilterOp): boolean => op === "isEmpty" || op === "isNotEmpty"

const DAY = /^\d{4}-\d{2}-\d{2}$/u

/**
 * Whether a filter asks something a column of this kind can answer, and has what it compares with.
 * Only one that does is taken; one kept that no longer does is not applied.
 */
export const filterFits = (kind: FieldKind, filter: KeptFilter): filter is ViewFilter => {
	if (!isViewFilter(filter)) {
		return false
	}
	const { op, value } = filter
	if (!FILTER_OPS[kind].includes(op)) {
		return false
	}
	if (asksEmpty(op)) {
		return value === null
	}
	switch (FILTER_TAKES[kind]) {
		case "words": {
			return typeof value === "string" && value.trim() !== ""
		}
		case "number": {
			return typeof value === "number"
		}
		case "day": {
			return typeof value === "string" && DAY.test(value)
		}
		case "choices": {
			return typeof value === "object" && value !== null && value.length > 0
		}
		case "nothing": {
			return false
		}
	}
}
