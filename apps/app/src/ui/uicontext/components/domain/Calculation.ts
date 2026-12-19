import { Schema } from "effect"
import type { Item, Property, Value } from "./Record.ts"
import { formatDate, formatNumber, isEmpty, isList, readValue, valueKind } from "./RecordQuery.ts"

// What a column adds up to under a view's rows, on any host: a count of its values, a number's sum
// or average, a date's earliest, a checkbox's share checked. A view keeps one per field
// (`View.calculations`); the grid draws them in a row under its records, a phone in a summary.

export const Calculation = /* @__PURE__ */ Schema.Literals([
	"count_all",
	"count_values",
	"count_empty",
	"count_unique",
	"percent_empty",
	"percent_not_empty",
	"sum",
	"average",
	"median",
	"min",
	"max",
	"range",
	"earliest",
	"latest",
	"date_range",
	"checked",
	"unchecked",
	"percent_checked",
])
export type Calculation = typeof Calculation.Type

/** What each calculation is called in a menu, and in a cell before its result. */
export const calculationLabels: Record<
	Calculation,
	{ readonly menu: string; readonly short: string }
> = {
	count_all: { menu: "Count all", short: "Count" },
	count_values: { menu: "Count values", short: "Values" },
	count_empty: { menu: "Count empty", short: "Empty" },
	count_unique: { menu: "Count unique", short: "Unique" },
	percent_empty: { menu: "Percent empty", short: "Empty" },
	percent_not_empty: { menu: "Percent not empty", short: "Not empty" },
	sum: { menu: "Sum", short: "Sum" },
	average: { menu: "Average", short: "Average" },
	median: { menu: "Median", short: "Median" },
	min: { menu: "Min", short: "Min" },
	max: { menu: "Max", short: "Max" },
	range: { menu: "Range", short: "Range" },
	earliest: { menu: "Earliest date", short: "Earliest" },
	latest: { menu: "Latest date", short: "Latest" },
	date_range: { menu: "Date range", short: "Range" },
	checked: { menu: "Checked", short: "Checked" },
	unchecked: { menu: "Unchecked", short: "Unchecked" },
	percent_checked: { menu: "Percent checked", short: "Checked" },
}

const counts: ReadonlyArray<Calculation> = [
	"count_all",
	"count_values",
	"count_empty",
	"count_unique",
	"percent_empty",
	"percent_not_empty",
]
const byKind = {
	number: ["sum", "average", "median", "min", "max", "range"],
	date: ["earliest", "latest", "date_range"],
	checkbox: ["checked", "unchecked", "percent_checked"],
} as const satisfies Record<string, ReadonlyArray<Calculation>>

/** The calculations that fit a field, in menu order: every count, then its kind's own. A rating adds up as a number. */
export const calculationsFor = (property: Property): ReadonlyArray<Calculation> => {
	const kind = valueKind(property)
	if (kind === "checkbox") {
		return ["count_all", ...byKind.checkbox]
	}
	const own =
		kind === "number" || kind === "rating" ? byKind.number : kind === "date" ? byKind.date : []
	return [...counts, ...own]
}

/** A view's calculation for a field, if it names one that fits. */
export const calculationOf = (
	calculations: Readonly<Record<string, string>> | undefined,
	property: Property,
): Calculation | undefined => {
	const named = calculations?.[property.key]
	return calculationsFor(property).find((c) => c === named)
}

const numbers = (values: ReadonlyArray<Value>): ReadonlyArray<number> =>
	values.flatMap((v) => (typeof v === "number" && Number.isFinite(v) ? [v] : []))
const days = (values: ReadonlyArray<Value>): ReadonlyArray<string> =>
	values.flatMap((v) => (typeof v === "string" && v !== "" ? [v] : [])).sort()
const percent = (part: number, whole: number) =>
	`${whole === 0 ? 0 : Math.round((part / whole) * 100)}%`
const median = (sorted: ReadonlyArray<number>) => {
	const mid = Math.floor(sorted.length / 2)
	const at = sorted[mid] ?? 0
	return sorted.length % 2 === 1 ? at : ((sorted[mid - 1] ?? 0) + at) / 2
}
/** One value as a key for counting distinct ones: a list counts by its items in order. */
const keyOf = (value: Value) => (Array.isArray(value) ? value.join("\u0000") : String(value))

/**
 * A field's calculation over `items`, as the cell shows it: "12", "40%", "$4,200", "Dec 4 – Jan 31".
 * Null when there is nothing to say, as a sum over no numbers.
 */
export const calculate = (
	calculation: Calculation,
	property: Property,
	items: ReadonlyArray<Item>,
	locale?: string,
): string | null => {
	const values = items.map((item) => readValue(item, property.key))
	const filled = values.filter((v) => !isEmpty(v) && v !== false)
	const asNumber = (n: number) => formatNumber(property, Math.round(n * 100) / 100, locale)
	switch (calculation) {
		case "count_all":
			return new Intl.NumberFormat(locale).format(items.length)
		case "count_values":
			return new Intl.NumberFormat(locale).format(filled.length)
		case "count_empty":
			return new Intl.NumberFormat(locale).format(items.length - filled.length)
		case "count_unique":
			return new Intl.NumberFormat(locale).format(
				new Set(filled.flatMap((v) => (isList(v) ? v : [keyOf(v)]))).size,
			)
		case "percent_empty":
			return percent(items.length - filled.length, items.length)
		case "percent_not_empty":
			return percent(filled.length, items.length)
		case "checked":
			return new Intl.NumberFormat(locale).format(values.filter((v) => v === true).length)
		case "unchecked":
			return new Intl.NumberFormat(locale).format(values.filter((v) => v !== true).length)
		case "percent_checked":
			return percent(values.filter((v) => v === true).length, items.length)
		case "earliest":
		case "latest":
		case "date_range": {
			const sorted = days(values)
			if (sorted.length === 0) {
				return null
			}
			const first = formatDate(sorted[0] ?? "", locale)
			const last = formatDate(sorted.at(-1) ?? "", locale)
			return calculation === "earliest"
				? first
				: calculation === "latest"
					? last
					: first === last
						? first
						: `${first} – ${last}`
		}
		default: {
			const found = numbers(values)
			if (found.length === 0) {
				return null
			}
			const sorted = [...found].sort((a, b) => a - b)
			const least = sorted[0] ?? 0
			const most = sorted.at(-1) ?? 0
			const sum = found.reduce((a, b) => a + b, 0)
			switch (calculation) {
				case "sum":
					return asNumber(sum)
				case "average":
					return asNumber(sum / found.length)
				case "median":
					return asNumber(median(sorted))
				case "min":
					return asNumber(least)
				case "max":
					return asNumber(most)
				case "range":
					return asNumber(most - least)
			}
			return null
		}
	}
}
