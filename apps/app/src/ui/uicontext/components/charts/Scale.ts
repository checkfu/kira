import type { TimeUnit } from "./Format.ts"

// The arithmetic under every chart: scales, ticks, stacking, nearest-point search and decimation.
// Pure functions of numbers, so they're tested on their own and run the same on the server.

export interface Ticks {
	readonly min: number
	readonly max: number
	readonly step: number
	readonly values: ReadonlyArray<number>
}

/** A step of 1, 2, 2.5 or 5 times a power of ten that splits `span` into about `count` parts. */
export const niceStep = (span: number, count: number): number => {
	if (!(span > 0) || !Number.isFinite(span)) {
		return 1
	}
	const raw = span / Math.max(1, count)
	const power = 10 ** Math.floor(Math.log10(raw))
	const fraction = raw / power
	const nice =
		fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10
	return nice * power
}

const clean = (n: number, step: number) => {
	// 0.1 + 0.2 shouldn't print as 0.30000000000000004
	const digits = Math.max(0, -Math.floor(Math.log10(step)) + 2)
	return Number(n.toFixed(Math.min(20, digits)))
}

/**
 * Round numbers covering [min, max] in about `count` steps, starting and ending on a tick. A flat or
 * empty range still gets a readable axis: [0, 0] becomes 0–1, and [5, 5] spreads around 5.
 */
export const niceTicks = (min: number, max: number, count = 5): Ticks => {
	let lo = Number.isFinite(min) ? min : 0
	let hi = Number.isFinite(max) ? max : 0
	if (lo > hi) {
		;[lo, hi] = [hi, lo]
	}
	if (lo === hi) {
		if (lo === 0) {
			hi = 1
		} else if (lo > 0) {
			lo = 0
		} else {
			hi = 0
		}
	}
	const step = niceStep(hi - lo, count)
	const start = Math.floor(lo / step + 1e-9) * step
	const end = Math.ceil(hi / step - 1e-9) * step
	const values: Array<number> = []
	for (let i = 0, v = start; v <= end + step / 2 && i < 100; i++, v = start + i * step) {
		values.push(clean(v, step))
	}
	return { min: clean(start, step), max: clean(end, step), step, values }
}

/** Map [d0, d1] onto [r0, r1]. A zero-width domain maps everything to the middle of the range. */
export const linear = (d0: number, d1: number, r0: number, r1: number) => {
	const span = d1 - d0
	return span === 0 ? () => (r0 + r1) / 2 : (v: number) => r0 + ((v - d0) / span) * (r1 - r0)
}

/** The band for each of `n` categories along [r0, r1]: its start and width, with `gap` (0–1) of it left as air. */
export const bands = (n: number, r0: number, r1: number, gap = 0.3) => {
	const size = n === 0 ? 0 : (r1 - r0) / n
	return {
		size,
		inner: size * (1 - gap),
		start: (i: number) => r0 + i * size + (size * gap) / 2,
		center: (i: number) => r0 + (i + 0.5) * size,
	}
}

/** The index of the value in sorted `xs` nearest to `x`. -1 for an empty list. */
export const nearestIndex = (xs: ArrayLike<number>, x: number): number => {
	const n = xs.length
	if (n === 0) {
		return -1
	}
	let lo = 0
	let hi = n - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if ((xs[mid] ?? 0) < x) {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	if (lo > 0 && Math.abs((xs[lo - 1] ?? 0) - x) <= Math.abs((xs[lo] ?? 0) - x)) {
		return lo - 1
	}
	return lo
}

/**
 * The indices worth drawing when there are more points than pixels: per pixel column, the first,
 * the lowest, the highest and the last point, so spikes and dips survive and the line looks the same
 * as drawing every point. Gaps (null) are kept so a broken line stays broken.
 */
export const decimate = (
	xs: ArrayLike<number>,
	ys: ArrayLike<number | null>,
	toPixel: (x: number) => number,
): ReadonlyArray<number> => {
	const n = xs.length
	const keep: Array<number> = []
	let column = Number.NaN
	let first = -1
	let low = -1
	let high = -1
	let last = -1
	const flush = () => {
		if (first < 0) {
			return
		}
		const picked = [first, low, high, last]
			.filter((i, at, all) => i >= 0 && all.indexOf(i) === at)
			.sort((a, b) => a - b)
		keep.push(...picked)
		first = low = high = last = -1
	}
	for (let i = 0; i < n; i++) {
		const y = ys[i]
		if (y === null || y === undefined) {
			flush()
			keep.push(i)
			column = Number.NaN
			continue
		}
		const c = Math.floor(toPixel(xs[i] ?? 0))
		if (c !== column) {
			flush()
			column = c
			first = low = high = last = i
			continue
		}
		last = i
		if (y < (ys[low] ?? y)) {
			low = i
		}
		if (y > (ys[high] ?? y)) {
			high = i
		}
	}
	flush()
	return keep
}

/**
 * Stack series on each other at each x. Positive values stack up from zero and negative ones down,
 * so a negative month doesn't hide under a positive one. `percent` scales each x to a 0–1 share.
 * Returns each series' [base, top] per x; a missing value has no extent.
 */
export const stack = (
	values: ReadonlyArray<ReadonlyArray<number | null>>,
	percent = false,
): ReadonlyArray<ReadonlyArray<readonly [number, number] | null>> => {
	const length = Math.max(0, ...values.map((v) => v.length))
	const out = values.map(() => new Array<readonly [number, number] | null>(length).fill(null))
	for (let i = 0; i < length; i++) {
		let total = 0
		if (percent) {
			for (const series of values) {
				total += Math.abs(series[i] ?? 0)
			}
		}
		let up = 0
		let down = 0
		values.forEach((series, s) => {
			const raw = series[i]
			if (raw === null || raw === undefined) {
				return
			}
			const v = percent ? (total === 0 ? 0 : raw / total) : raw
			const row = out[s]
			if (row === undefined) {
				return
			}
			if (v >= 0) {
				row[i] = [up, up + v]
				up += v
			} else {
				row[i] = [down + v, down]
				down += v
			}
		})
	}
	return out
}

const day = 86_400_000
const unitSpans: ReadonlyArray<readonly [TimeUnit, number]> = [
	["hour", 3_600_000],
	["day", day],
	["week", 7 * day],
	["month", 30 * day],
	["quarter", 91 * day],
	["year", 365 * day],
]

/** The unit that reads naturally for points spaced `spacing` ms apart. */
export const unitFor = (spacing: number): TimeUnit => {
	if (spacing < day * 0.9) {
		return "hour"
	}
	if (spacing < day * 6) {
		return "day"
	}
	if (spacing < day * 27) {
		return "week"
	}
	if (spacing < day * 85) {
		return "month"
	}
	if (spacing < day * 360) {
		return "quarter"
	}
	return "year"
}

const startOf = (ms: number, unit: TimeUnit, every: number) => {
	const d = new Date(ms)
	switch (unit) {
		case "hour":
			return Date.UTC(
				d.getUTCFullYear(),
				d.getUTCMonth(),
				d.getUTCDate(),
				Math.floor(d.getUTCHours() / every) * every,
			)
		case "day":
			return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
		case "week": {
			// weeks start on Monday
			const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
			return start - ((d.getUTCDay() + 6) % 7) * day
		}
		case "month":
		case "quarter":
			return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / every) * every, 1)
		case "year":
			return Date.UTC(Math.floor(d.getUTCFullYear() / every) * every, 0, 1)
	}
}

const add = (ms: number, unit: TimeUnit, n: number) => {
	const d = new Date(ms)
	switch (unit) {
		case "hour":
			return ms + n * 3_600_000
		case "day":
			return ms + n * day
		case "week":
			return ms + n * 7 * day
		case "month":
		case "quarter":
			return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)
		case "year":
			return Date.UTC(d.getUTCFullYear() + n, 0, 1)
	}
}

const steps: ReadonlyArray<readonly [TimeUnit, number]> = [
	["hour", 1],
	["hour", 3],
	["hour", 6],
	["hour", 12],
	["day", 1],
	["day", 2],
	["week", 1],
	["week", 2],
	["month", 1],
	["month", 2],
	["month", 3],
	["month", 6],
	["year", 1],
	["year", 2],
	["year", 5],
	["year", 10],
]

/**
 * Calendar ticks across [min, max]: whole hours, days, Mondays, month starts or years, at most about
 * `count` of them, and the unit their labels read in.
 */
export const timeTicks = (
	min: number,
	max: number,
	count: number,
): { readonly unit: TimeUnit; readonly values: ReadonlyArray<number> } => {
	if (!(max > min)) {
		return { unit: "day", values: Number.isFinite(min) ? [min] : [] }
	}
	const span = max - min
	const target = Math.max(1, count)
	const spanOf = (unit: TimeUnit) => unitSpans.find(([u]) => u === unit)?.[1] ?? day
	const [unit, every] =
		steps.find(([unit, every]) => span / (spanOf(unit) * every) <= target) ??
		(["year", Math.ceil(span / (365 * day) / target)] as const)
	const values: Array<number> = []
	let t = startOf(min, unit, every)
	for (let guard = 0; t <= max && guard < 500; guard++) {
		if (t >= min) {
			values.push(t)
		}
		t = add(t, unit, every)
	}
	return { unit: unit === "month" && every === 3 ? "quarter" : unit, values }
}

/**
 * A smooth path through points that never overshoots them (monotone cubic), so a smoothed line
 * never shows a dip or a peak the data doesn't have.
 */
export const monotonePath = (points: ReadonlyArray<readonly [number, number]>): string => {
	const n = points.length
	if (n === 0) {
		return ""
	}
	const first = points[0] ?? [0, 0]
	if (n < 3) {
		return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${round(x)},${round(y)}`).join("")
	}
	const slopes: Array<number> = []
	const deltas: Array<number> = []
	for (let i = 0; i < n - 1; i++) {
		const [x0, y0] = points[i] ?? first
		const [x1, y1] = points[i + 1] ?? first
		deltas.push(x1 === x0 ? 0 : (y1 - y0) / (x1 - x0))
	}
	slopes.push(deltas[0] ?? 0)
	for (let i = 1; i < n - 1; i++) {
		const a = deltas[i - 1] ?? 0
		const b = deltas[i] ?? 0
		// the harmonic mean of the neighbouring slopes, and flat at a peak or a dip
		slopes.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b))
	}
	slopes.push(deltas[n - 2] ?? 0)
	let d = `M${round(first[0])},${round(first[1])}`
	for (let i = 0; i < n - 1; i++) {
		const [x0, y0] = points[i] ?? first
		const [x1, y1] = points[i + 1] ?? first
		const h = (x1 - x0) / 3
		d += `C${round(x0 + h)},${round(y0 + h * (slopes[i] ?? 0))},${round(x1 - h)},${round(y1 - h * (slopes[i + 1] ?? 0))},${round(x1)},${round(y1)}`
	}
	return d
}

/** Coordinates to a tenth of a pixel: sharp enough, and a much shorter path. */
export const round = (n: number) => Math.round(n * 10) / 10
