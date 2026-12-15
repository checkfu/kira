import type { ChartFormat, ChartX, ChartXAxis } from "./Data.ts"

// Values and dates as people read them, through Intl, so every locale gets its own digits,
// separators and month names. Formatters are built once per options and kept: building one costs
// far more than using it, and an axis formats every tick on every render.

const numberFormats = new Map<string, Intl.NumberFormat>()
const dateFormats = new Map<string, Intl.DateTimeFormat>()

const numberFormat = (locale: string | undefined, options: Intl.NumberFormatOptions) => {
	const key = `${locale ?? ""}|${JSON.stringify(options)}`
	let format = numberFormats.get(key)
	if (format === undefined) {
		format = new Intl.NumberFormat(locale, options)
		numberFormats.set(key, format)
	}
	return format
}

const dateFormat = (locale: string | undefined, options: Intl.DateTimeFormatOptions) => {
	const key = `${locale ?? ""}|${JSON.stringify(options)}`
	let format = dateFormats.get(key)
	if (format === undefined) {
		format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options })
		dateFormats.set(key, format)
	}
	return format
}

const optionsOf = (format: ChartFormat, compact: boolean): Intl.NumberFormatOptions => {
	const digits = format.digits
	const shorten: Intl.NumberFormatOptions = compact
		? { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: digits ?? 1 }
		: {}
	switch (format.style) {
		case "currency":
			return {
				style: "currency",
				currency: format.currency ?? "USD",
				...(digits === undefined
					? {}
					: { minimumFractionDigits: digits, maximumFractionDigits: digits }),
				...shorten,
			}
		case "percent":
			return { style: "percent", maximumFractionDigits: digits ?? 1 }
		case "unit":
			return {
				style: "unit",
				unit: format.unit ?? "millisecond",
				unitDisplay: "short",
				maximumFractionDigits: digits ?? 1,
				...shorten,
			}
		case "compact":
			return { notation: "compact", maximumFractionDigits: digits ?? 1 }
		case "number":
			return { maximumFractionDigits: digits ?? 1, ...shorten }
	}
}

export const numberStyle: ChartFormat = { style: "number" }

/** A value in full, for a tooltip or the table: "$48,210", "12.4%", "320 ms". Missing reads "—". */
export const formatValue = (
	value: number | null | undefined,
	format: ChartFormat = numberStyle,
	locale?: string,
): string =>
	value === null || value === undefined || !Number.isFinite(value)
		? "—"
		: numberFormat(locale, optionsOf(format, false)).format(value)

/** A value short enough for a stat or a label: "$48.2K", "1.2M", "12.4%". */
export const formatShort = (
	value: number | null | undefined,
	format: ChartFormat = numberStyle,
	locale?: string,
): string =>
	value === null || value === undefined || !Number.isFinite(value)
		? "—"
		: numberFormat(
				locale,
				optionsOf(format, format.style !== "percent" && Math.abs(value) >= 10_000),
			).format(value)

/** The fewest decimals, up to 3, that write `step` exactly: 0.25 needs 2, 500 needs none. */
const decimalsOf = (step: number) => {
	for (let digits = 0; digits < 3; digits++) {
		const scaled = step * 10 ** digits
		if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, scaled)) {
			return digits
		}
	}
	return 3
}

/**
 * Tick labels for one axis, in one style for every tick: in full under 10,000 and compact from there
 * ("0, 2,500, 5,000" but "0, 20K, 40K"), with as many decimals as the step between ticks needs.
 */
export const tickFormatter = (
	ticks: ReadonlyArray<number>,
	format: ChartFormat = numberStyle,
	locale?: string,
) => {
	const largest = Math.max(0, ...ticks.map(Math.abs))
	const step = ticks.length > 1 ? Math.abs((ticks[1] ?? 0) - (ticks[0] ?? 0)) : 1
	const compact = format.style !== "percent" && largest >= 10_000
	const scaled = compact
		? step / 10 ** (Math.floor(Math.log10(largest) / 3) * 3)
		: format.style === "percent"
			? step * 100
			: step
	const digits = decimalsOf(scaled)
	const options = optionsOf({ ...format, digits }, compact)
	const base: Intl.NumberFormatOptions =
		format.style === "currency" && !compact
			? { ...options, minimumFractionDigits: digits, maximumFractionDigits: digits }
			: { ...options, maximumFractionDigits: digits }
	const formatter = numberFormat(locale, base)
	if (format.style !== "unit") {
		return (value: number) => formatter.format(Object.is(value, -0) ? 0 : value)
	}
	// a unit on every tick is noise: the top tick names it, the rest are numbers
	const plain = numberFormat(locale, {
		...base,
		style: "decimal",
		unit: undefined,
		unitDisplay: undefined,
	})
	const top = Math.max(...ticks)
	return (value: number) =>
		(value === top ? formatter : plain).format(Object.is(value, -0) ? 0 : value)
}

/** A signed change: "+12.4%", "−$1,200". Uses a true minus sign. */
export const formatDelta = (
	value: number,
	format: ChartFormat = { style: "percent" },
	locale?: string,
): string => {
	const text = formatShort(Math.abs(value), format, locale)
	return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

export type TimeUnit = NonNullable<ChartXAxis["unit"]>

/** A time value as epoch milliseconds, from a number or an ISO date. NaN when it isn't one. */
export const timeOf = (x: ChartX): number =>
	typeof x === "number" ? x : Date.parse(x.length === 10 ? `${x}T00:00:00Z` : x)

const tickOptions: Record<TimeUnit, Intl.DateTimeFormatOptions> = {
	hour: { hour: "numeric" },
	day: { month: "short", day: "numeric" },
	week: { month: "short", day: "numeric" },
	month: { month: "short" },
	quarter: { month: "short" },
	year: { year: "numeric" },
}
const fullOptions: Record<TimeUnit, Intl.DateTimeFormatOptions> = {
	hour: { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
	day: { weekday: "short", month: "short", day: "numeric", year: "numeric" },
	week: { month: "short", day: "numeric", year: "numeric" },
	month: { month: "long", year: "numeric" },
	quarter: { month: "short", year: "numeric" },
	year: { year: "numeric" },
}

/** A date for an axis tick: "Nov 30", "Dec", "2026". January ticks of a monthly axis add the year. */
export const formatTick = (ms: number, unit: TimeUnit, locale?: string): string => {
	const date = new Date(ms)
	if ((unit === "month" || unit === "quarter") && date.getUTCMonth() === 0) {
		return dateFormat(locale, { month: "short", year: "numeric" }).format(date)
	}
	if (unit === "hour" && date.getUTCHours() === 0) {
		return dateFormat(locale, { month: "short", day: "numeric" }).format(date)
	}
	return dateFormat(locale, tickOptions[unit]).format(date)
}

/** A date in full, for a tooltip or the table: "Mon, Nov 30, 2026", "November 2026". */
export const formatTime = (ms: number, unit: TimeUnit, locale?: string): string => {
	if (!Number.isFinite(ms)) {
		return "—"
	}
	if (unit === "quarter") {
		const date = new Date(ms)
		return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`
	}
	return dateFormat(locale, fullOptions[unit]).format(new Date(ms))
}

/** How an x value reads in full: a category as given, a time by the axis's unit. */
export const formatX = (
	x: ChartX,
	axis: { readonly kind: "category" | "time" },
	unit: TimeUnit,
	locale?: string,
): string => (axis.kind === "time" ? formatTime(timeOf(x), unit, locale) : String(x))
