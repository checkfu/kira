import { Schema } from "effect"
import { ChartFormat, ChartSeries, ChartStatus, ChartXAxis } from "./Data.ts"
import type { ChartColor, ChartX } from "./Data.ts"
import { formatTick, formatValue, formatX, tickFormatter, timeOf } from "./Format.ts"
import type { TimeUnit } from "./Format.ts"
import {
	bands,
	decimate,
	linear,
	monotonePath,
	niceStep,
	niceTicks,
	round,
	stack,
	timeTicks,
	unitFor,
} from "./Scale.ts"
import type { Ticks } from "./Scale.ts"

// What a line, area, bar or combo chart draws, from its props and a width: the axes, the ticks and
// their labels, each series' paths, and the values at an x. Pure, with no host, so the browser's
// Chart and the phone's draw the same chart.

export const ChartType = /* @__PURE__ */ Schema.Literals(["line", "area", "bar", "combo"])
export type ChartType = typeof ChartType.Type

export const ChartProps = /* @__PURE__ */ Schema.Struct({
	type: ChartType,
	/** what the chart shows, for screen readers and the table's caption: "Monthly recurring revenue" */
	label: Schema.String,
	series: Schema.Array(ChartSeries),
	/** the x axis: categories in the order given (the default), or time */
	x: Schema.optional(ChartXAxis),
	/** how values read; a series' own format wins for it */
	format: Schema.optional(ChartFormat),
	/** a combo chart's end axis format */
	endFormat: Schema.optional(ChartFormat),
	/** stack areas or bars; `percent` shows each x as shares of 100% */
	stacked: Schema.optional(Schema.Literals(["none", "stacked", "percent"])),
	/** bars run sideways, categories down the side: for long names or ranked lists */
	horizontal: Schema.optional(Schema.Boolean),
	curve: Schema.optional(Schema.Literals(["linear", "smooth", "step"])),
	/** a dot on every point, when there's room for them */
	markers: Schema.optional(Schema.Boolean),
	/** start the value axis at zero; bars and areas always do. True by default */
	zero: Schema.optional(Schema.Boolean),
	/** the plot's height in pixels, axes included; 240 by default */
	height: Schema.optional(Schema.Finite),
	/** series ids to hide. Leave it out and the chart keeps track itself; pass it to own it */
	hidden: Schema.optional(Schema.Array(Schema.String)),
	/** false hides the legend; it shows by default for two or more series */
	legend: Schema.optional(Schema.Boolean),
	/** false drops the View as table button; the hidden table for screen readers stays */
	tableToggle: Schema.optional(Schema.Boolean),
	status: Schema.optional(ChartStatus),
	/** what went wrong, said plainly, under "Couldn't load this chart." */
	error: Schema.optional(Schema.String),
	/** what an empty chart says: "No deploys in this period." */
	empty: Schema.optional(Schema.String),
	locale: Schema.optional(Schema.String),
})
export type ChartProps = typeof ChartProps.Type

export interface Mark {
	readonly id: string
	readonly index: number
	readonly series: ChartSeries
	readonly kind: "line" | "area" | "bar"
	readonly line?: string
	readonly area?: string
	readonly bars?: ReadonlyArray<{ readonly key: number; readonly d: string }>
	readonly dots?: ReadonlyArray<readonly [number, number]>
	readonly end?: readonly [number, number] | undefined
	/** the y (or x, sideways) of each point's top, for the hover dots */
	readonly tops: ReadonlyArray<number | null>
}

export interface Layout {
	readonly width: number
	readonly height: number
	readonly left: number
	readonly right: number
	readonly top: number
	readonly bottom: number
	readonly keys: ReadonlyArray<ChartX>
	/** numeric positions of the keys: epoch ms on a time axis, the index otherwise */
	readonly xs: ReadonlyArray<number>
	readonly values: ReadonlyArray<ReadonlyArray<number | null>>
	readonly visible: ReadonlyArray<number>
	readonly unit: TimeUnit
	readonly banded: boolean
	readonly band: number
	readonly position: (i: number) => number
	readonly yTicks: ReadonlyArray<{
		readonly at: number
		readonly label: string
		readonly zero: boolean
	}>
	readonly endTicks: ReadonlyArray<{ readonly at: number; readonly label: string }>
	readonly xTicks: ReadonlyArray<{
		readonly at: number
		readonly label: string
		readonly anchor: "start" | "middle" | "end"
	}>
	readonly zeroAt: number | null
	readonly marks: ReadonlyArray<Mark>
	readonly startTitle: string | undefined
	readonly endTitle: string | undefined
	readonly valueLabels: ReadonlyArray<{
		readonly key: string
		readonly x: number
		readonly y: number
		readonly text: string
	}>
}

const charWidth = 6.6
// a tick's few wide glyphs, "%" above all, are near twice a digit's width
const wide = /[%MW@]/gu
export const textWidth = (text: string) =>
	text.length * charWidth + (text.match(wide)?.length ?? 0) * 4

export const fit = (text: string, room: number) => {
	const max = Math.max(1, Math.floor(room / charWidth))
	return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`
}

/** Ticks for a second axis that land on the first axis's gridlines: same count of steps, nice numbers. */
export const alignedTicks = (lo: number, hi: number, intervals: number, zero = true): Ticks => {
	const min = zero ? Math.min(0, lo) : lo
	const max = Math.max(zero ? 0 : hi, hi, min + 1)
	let step = niceStep(max - min, intervals)
	for (let guard = 0; guard < 20; guard++) {
		const start = Math.floor(min / step + 1e-9) * step
		if (start + step * intervals >= max - 1e-9) {
			return {
				min: start,
				max: start + step * intervals,
				step,
				values: Array.from({ length: intervals + 1 }, (_, i) =>
					Number((start + i * step).toPrecision(12)),
				),
			}
		}
		step = niceStep(step * 1.01 * intervals, intervals)
	}
	return niceTicks(min, max, intervals)
}

export const roundedBar = (
	x: number,
	y0: number,
	w: number,
	y1: number,
	r: number,
	horizontal: boolean,
) => {
	// y0 is the baseline end, y1 the data end; only the data end is rounded
	if (horizontal) {
		const grow = y1 >= y0 ? 1 : -1
		const len = Math.abs(y1 - y0)
		const rr = Math.min(r, w / 2, len)
		const top = x
		const bottom = x + w
		return `M${round(y0)},${round(top)}H${round(y1 - grow * rr)}Q${round(y1)},${round(top)} ${round(y1)},${round(top + rr)}V${round(bottom - rr)}Q${round(y1)},${round(bottom)} ${round(y1 - grow * rr)},${round(bottom)}H${round(y0)}Z`
	}
	const up = y1 <= y0 ? 1 : -1
	const len = Math.abs(y1 - y0)
	const rr = Math.min(r, w / 2, len)
	return `M${round(x)},${round(y0)}V${round(y1 + up * rr)}Q${round(x)},${round(y1)} ${round(x + rr)},${round(y1)}H${round(x + w - rr)}Q${round(x + w)},${round(y1)} ${round(x + w)},${round(y1 + up * rr)}V${round(y0)}Z`
}

export const linePath = (
	points: ReadonlyArray<readonly [number, number] | null>,
	curve: "linear" | "smooth" | "step",
) => {
	let d = ""
	let run: Array<readonly [number, number]> = []
	const flush = () => {
		if (run.length === 0) {
			return
		}
		if (curve === "smooth") {
			d += monotonePath(run)
		} else if (curve === "step") {
			run.forEach(
				([x, y], i) => (d += i === 0 ? `M${round(x)},${round(y)}` : `H${round(x)}V${round(y)}`),
			)
		} else {
			run.forEach(([x, y], i) => (d += `${i === 0 ? "M" : "L"}${round(x)},${round(y)}`))
		}
		run = []
	}
	for (const point of points) {
		if (point === null) {
			flush()
		} else {
			run.push(point)
		}
	}
	flush()
	return d
}

interface Aligned {
	readonly keys: ReadonlyArray<ChartX>
	readonly xs: ReadonlyArray<number>
	readonly values: ReadonlyArray<ReadonlyArray<number | null>>
}

/** Every series' values on one shared list of x keys, so the tooltip can read them all at one x. */
const align = (series: ReadonlyArray<ChartSeries>, time: boolean): Aligned => {
	const first = series[0]?.points ?? []
	// the common case: every series has the same x's in the same order
	const shared = series.every(
		(s) => s.points.length === first.length && s.points.every((p, i) => p.x === first[i]?.x),
	)
	if (shared) {
		const xs = first.map((p, i) => (time ? timeOf(p.x) : i))
		const sorted = !time || xs.every((x, i) => i === 0 || x >= (xs[i - 1] ?? x))
		if (sorted) {
			return {
				keys: first.map((p) => p.x),
				xs,
				values: series.map((s) => s.points.map((p) => p.y)),
			}
		}
	}
	const order = new Map<string, { readonly x: ChartX; readonly at: number }>()
	for (const s of series) {
		for (const p of s.points) {
			const id = String(p.x)
			if (!order.has(id)) {
				order.set(id, { x: p.x, at: time ? timeOf(p.x) : order.size })
			}
		}
	}
	const entries = [...order.values()]
	if (time) {
		entries.sort((a, b) => a.at - b.at)
	}
	const indexOf = new Map(entries.map((e, i) => [String(e.x), i]))
	return {
		keys: entries.map((e) => e.x),
		xs: entries.map((e, i) => (time ? e.at : i)),
		values: series.map((s) => {
			const row = new Array<number | null>(entries.length).fill(null)
			for (const p of s.points) {
				const i = indexOf.get(String(p.x))
				if (i !== undefined) {
					row[i] = p.y
				}
			}
			return row
		}),
	}
}

const alignCache = new WeakMap<object, { readonly time: boolean; readonly aligned: Aligned }>()
const alignedOf = (series: ReadonlyArray<ChartSeries>, time: boolean) => {
	const cached = alignCache.get(series)
	if (cached !== undefined && cached.time === time) {
		return cached.aligned
	}
	const aligned = align(series, time)
	alignCache.set(series, { time, aligned })
	return aligned
}

const layoutCache = new WeakMap<object, { readonly key: string; readonly layout: Layout }>()

/** The chart's geometry at a width. Kept per series list and settings, so hovering doesn't rebuild it. */
export const chartLayout = (
	props: ChartProps,
	width: number,
	hidden: ReadonlyArray<string>,
): Layout => {
	const key = [
		width,
		hidden.join("\u0000"),
		props.type,
		props.stacked,
		props.horizontal,
		props.curve,
		props.markers,
		props.zero,
		props.height,
		props.x?.kind,
		props.x?.unit,
		JSON.stringify(props.format ?? null),
		JSON.stringify(props.endFormat ?? null),
		props.locale,
	].join("|")
	const cached = layoutCache.get(props.series)
	if (cached !== undefined && cached.key === key) {
		return cached.layout
	}
	const layout = computeLayout(props, width, hidden)
	layoutCache.set(props.series, { key, layout })
	return layout
}

const computeLayout = (props: ChartProps, width: number, hidden: ReadonlyArray<string>): Layout => {
	const height = props.height ?? 240
	const time = props.x?.kind === "time"
	const type = props.type
	const horizontal = type === "bar" && props.horizontal === true
	const stacking = props.stacked ?? "none"
	const stacked = stacking !== "none" && (type === "area" || type === "bar")
	const percent = stacked && stacking === "percent"
	const banded = type === "bar" || type === "combo"
	const { keys, xs, values } = alignedOf(props.series, time)
	const n = keys.length
	const visible = props.series
		.map((_, i) => i)
		.filter((i) => !hidden.includes(props.series[i]?.id ?? ""))
	const kindOf = (s: ChartSeries | undefined): Mark["kind"] =>
		type === "combo" ? ((s?.mark ?? "bar") === "bar" ? "bar" : "line") : type
	const onEnd = (s: ChartSeries | undefined) => type === "combo" && s?.axis === "end"
	const format = percent ? ({ style: "percent" } as const) : props.format
	const locale = props.locale

	// the value domain, per axis
	const stackedValues = stacked
		? stack(
				visible.map((i) => values[i] ?? []),
				percent,
			)
		: []
	let lo = Number.POSITIVE_INFINITY
	let hi = Number.NEGATIVE_INFINITY
	let endLo = Number.POSITIVE_INFINITY
	let endHi = Number.NEGATIVE_INFINITY
	visible.forEach((s, v) => {
		const row = values[s] ?? []
		const end = onEnd(props.series[s])
		for (let i = 0; i < n; i++) {
			const extent = stacked ? stackedValues[v]?.[i] : undefined
			const y = row[i]
			if (y === null || y === undefined) {
				continue
			}
			const [a, b] = extent ?? [y, y]
			if (end) {
				endLo = Math.min(endLo, a)
				endHi = Math.max(endHi, b)
			} else {
				lo = Math.min(lo, a)
				hi = Math.max(hi, b)
			}
		}
	})
	if (!Number.isFinite(lo)) {
		;[lo, hi] = [0, 0]
	}
	// bars and areas grow from zero, so their axis always holds it; a line's may start nearer its data
	const needsZero = (end: boolean) =>
		props.zero !== false ||
		visible.some((s) => onEnd(props.series[s]) === end && kindOf(props.series[s]) !== "line")
	if (needsZero(false)) {
		;[lo, hi] = [Math.min(0, lo), Math.max(0, hi)]
	}
	if (percent) {
		;[lo, hi] = [0, 1]
	}

	const tickCount = Math.max(2, Math.round((horizontal ? width : height) / (horizontal ? 110 : 56)))
	// all zeros: whole steps, not 0.25s
	const ticks =
		lo === 0 && hi === 0 && format?.style !== "percent"
			? niceTicks(0, Math.min(4, tickCount), tickCount)
			: niceTicks(lo, hi, tickCount)
	const hasEnd = type === "combo" && props.series.some((s) => s.axis === "end")
	const endTicks = hasEnd
		? alignedTicks(
				Number.isFinite(endLo) ? endLo : 0,
				Number.isFinite(endHi) ? endHi : 0,
				Math.max(1, ticks.values.length - 1),
				needsZero(true),
			)
		: undefined
	const label = tickFormatter(ticks.values, format, locale)
	const endLabel =
		endTicks === undefined
			? undefined
			: tickFormatter(endTicks.values, props.endFormat ?? props.series.find(onEnd)?.format, locale)

	// margins from what the labels need
	const unit: TimeUnit =
		props.x?.unit ?? (time && n > 1 ? unitFor(((xs[n - 1] ?? 0) - (xs[0] ?? 0)) / (n - 1)) : "day")
	const keyLabel = (i: number) =>
		time ? formatTick(xs[i] ?? 0, unit, locale) : String(keys[i] ?? "")
	const titles = type === "combo" && hasEnd
	const startTitle = titles
		? props.series
				.filter((s, i) => !onEnd(s) && visible.includes(i))
				.map((s) => s.label)
				.join(", ")
		: undefined
	const endTitle = titles
		? props.series
				.filter((s, i) => onEnd(s) && visible.includes(i))
				.map((s) => s.label)
				.join(", ")
		: undefined
	const top = titles ? 26 : 8
	const bottom = horizontal ? 24 : 26
	let left: number
	let right: number
	if (horizontal) {
		const longest = Math.max(0, ...keys.map((_, i) => textWidth(keyLabel(i))))
		left = Math.min(Math.max(48, width * 0.38), longest + 12)
		right = 12
	} else {
		left = Math.max(24, ...ticks.values.map((v) => textWidth(label(v)))) + 10
		right =
			endTicks === undefined || endLabel === undefined
				? 12
				: Math.max(24, ...endTicks.values.map((v) => textWidth(endLabel(v)))) + 10
	}
	// sideways bars with one series label their tips, so leave room for the longest value
	const tipLabels = horizontal && visible.length === 1 && !stacked
	const tipFormat = props.series[visible[0] ?? 0]?.format ?? format
	if (tipLabels) {
		right = Math.max(
			right,
			Math.max(
				0,
				...(values[visible[0] ?? 0] ?? []).map((v) => textWidth(formatValue(v, tipFormat, locale))),
			) + 10,
		)
	}
	const plotRight = Math.max(left + 10, width - right)
	const plotBottom = height - bottom

	// the category or time axis
	const along0 = horizontal ? top : left
	const along1 = horizontal ? plotBottom : plotRight
	const band = bands(n, along0, along1, horizontal ? 0.35 : 0.3)
	const timeScale = time && n > 0 ? linear(xs[0] ?? 0, xs[n - 1] ?? 0, along0, along1) : undefined
	const position = banded
		? band.center
		: timeScale !== undefined
			? (i: number) => timeScale(xs[i] ?? 0)
			: n <= 1
				? () => (along0 + along1) / 2
				: (i: number) => along0 + (i * (along1 - along0)) / (n - 1)

	// the value axis
	const valueScale = horizontal
		? linear(ticks.min, ticks.max, left, plotRight)
		: linear(ticks.min, ticks.max, plotBottom, top)
	const endScale =
		endTicks === undefined ? valueScale : linear(endTicks.min, endTicks.max, plotBottom, top)
	const zeroAt = ticks.min <= 0 && ticks.max >= 0 ? valueScale(0) : null

	const yTicks = ticks.values.map((v) => ({ at: valueScale(v), label: label(v), zero: v === 0 }))
	const endTickList =
		endTicks === undefined || endLabel === undefined
			? []
			: endTicks.values.map((v) => ({ at: endScale(v), label: endLabel(v) }))

	// category labels, thinned so they never collide, always keeping the last
	const xTicks: Array<Layout["xTicks"][number]> = []
	if (horizontal) {
		for (let i = 0; i < n; i++) {
			xTicks.push({ at: band.center(i), label: fit(keyLabel(i), left - 12), anchor: "end" })
		}
	} else if (time && !banded && timeScale !== undefined) {
		const t = timeTicks(
			xs[0] ?? 0,
			xs[n - 1] ?? 0,
			Math.max(2, Math.floor((plotRight - left) / 84)),
			unit,
		)
		for (const value of t.values) {
			const at = timeScale(value)
			xTicks.push({ at, label: formatTick(value, t.unit, locale), anchor: "middle" })
		}
	} else if (n > 0) {
		const room = plotRight - left
		// dates are never cut short; names shorten to their band (to ~8 characters) before any are dropped
		const natural = Math.max(...keys.map((_, i) => textWidth(keyLabel(i))))
		const widest = (time ? natural : Math.min(natural, Math.max(room / n - 8, 56))) + 14
		const every = Math.max(1, Math.ceil((n * widest) / Math.max(1, room)))
		for (let i = n - 1; i >= 0; i -= every) {
			xTicks.push({
				at: position(i),
				label: time ? keyLabel(i) : fit(keyLabel(i), every * (room / n) - 16),
				anchor: "middle",
			})
		}
		xTicks.reverse()
	}
	for (let i = 0; i < xTicks.length; i++) {
		const tick = xTicks[i]
		if (tick === undefined || horizontal) {
			continue
		}
		const half = textWidth(tick.label) / 2
		if (tick.at - half < 0) {
			xTicks[i] = { ...tick, anchor: "start", at: Math.max(0, tick.at - 4) }
		} else if (tick.at + half > width) {
			xTicks[i] = { ...tick, anchor: "end", at: Math.min(width, tick.at + 4) }
		}
	}
	// a label pulled in from an edge can land on its neighbour: drop the neighbour, keep the ends
	const extent = (tick: Layout["xTicks"][number]) => {
		const w = textWidth(tick.label)
		return tick.anchor === "start"
			? ([tick.at, tick.at + w] as const)
			: tick.anchor === "end"
				? ([tick.at - w, tick.at] as const)
				: ([tick.at - w / 2, tick.at + w / 2] as const)
	}
	if (!horizontal) {
		for (let i = xTicks.length - 2; i >= 0; i--) {
			const next = xTicks[i + 1]
			const tick = xTicks[i]
			if (next !== undefined && tick !== undefined && extent(tick)[1] + 8 > extent(next)[0]) {
				xTicks.splice(i, 1)
			}
		}
	}

	// marks
	const barSeries = visible.filter((s) => kindOf(props.series[s]) === "bar")
	const groups = stacked ? 1 : Math.max(1, barSeries.length)
	const gap = 2
	const barWidth = Math.max(1, Math.min(24, (band.inner - gap * (groups - 1)) / groups))
	const groupWidth = barWidth * groups + gap * (groups - 1)
	const curve = props.curve ?? "linear"
	const plotWidth = plotRight - left
	const decimating = !banded && n > plotWidth * 1.5
	const marks: Array<Mark> = []
	const valueLabels: Array<Layout["valueLabels"][number]> = []
	visible.forEach((s, v) => {
		const seriesDef = props.series[s]
		if (seriesDef === undefined) {
			return
		}
		const kind = kindOf(seriesDef)
		const row = values[s] ?? []
		const scale = onEnd(seriesDef) ? endScale : valueScale
		const extents = stacked ? stackedValues[v] : undefined
		const topOf = (i: number): number | null => {
			const y = row[i]
			if (y === null || y === undefined) {
				return null
			}
			const extent = extents?.[i]
			return scale(extent === undefined || extent === null ? y : y >= 0 ? extent[1] : extent[0])
		}
		const tops = Array.from({ length: n }, (_, i) => topOf(i))
		if (kind === "bar") {
			const slot = barSeries.indexOf(s)
			const bars: Array<{ key: number; d: string }> = []
			const stackTop = (i: number) => {
				// round only the outermost segment of a stack
				const y = row[i] ?? 0
				for (let later = v + 1; later < visible.length; later++) {
					const other = values[visible[later] ?? 0]?.[i]
					if (
						other !== null &&
						other !== undefined &&
						other !== 0 &&
						Math.sign(other) === Math.sign(y) &&
						kindOf(props.series[visible[later] ?? 0]) === "bar"
					) {
						return false
					}
				}
				return true
			}
			for (let i = 0; i < n; i++) {
				const y = row[i]
				if (y === null || y === undefined) {
					continue
				}
				if (y === 0) {
					// nothing to draw, but a labelled bar still says it's zero
					if (tipLabels) {
						valueLabels.push({
							key: `${s}-${i}`,
							x: scale(0) + 6,
							y: band.center(i),
							text: formatValue(0, tipFormat, locale),
						})
					}
					continue
				}
				const extent = extents?.[i]
				const [a, b] = extent ?? [0, y]
				const base = scale(y >= 0 ? a : b)
				const end = scale(y >= 0 ? b : a)
				const offset = stacked ? 0 : slot * (barWidth + gap)
				const start = band.center(i) - groupWidth / 2 + offset
				// a surface gap between stacked segments
				const isBase = !stacked || (y >= 0 ? a === 0 : b === 0)
				const inset = isBase ? 0 : gap
				const baseAt = horizontal
					? base + (y >= 0 ? inset : -inset)
					: base - (y >= 0 ? inset : -inset)
				const radius = stacked && !stackTop(i) ? 0 : 4
				if (Math.abs(end - baseAt) < 0.5 && !isBase) {
					continue
				}
				bars.push({ key: i, d: roundedBar(start, baseAt, barWidth, end, radius, horizontal) })
				if (tipLabels) {
					const text = formatValue(y, tipFormat, locale)
					valueLabels.push({
						key: `${s}-${i}`,
						x: end + (y >= 0 ? 6 : -6 - textWidth(text)),
						y: band.center(i),
						text,
					})
				}
			}
			marks.push({ id: seriesDef.id, index: s, series: seriesDef, kind, bars, tops })
			return
		}
		const indices = decimating
			? decimate(xs, row, (x) => (timeScale === undefined ? x : timeScale(x)))
			: Array.from({ length: n }, (_, i) => i)
		const points = indices.map((i) => {
			const t = tops[i]
			return t === null || t === undefined ? null : ([position(i), t] as const)
		})
		const line = linePath(points, curve)
		let area: string | undefined
		const baseOf = (i: number) => {
			const extent = extents?.[i]
			return extent === undefined || extent === null
				? scale(Math.max(ticks.min, Math.min(0, ticks.max)))
				: scale((row[i] ?? 0) >= 0 ? extent[0] : extent[1])
		}

		if (kind === "area") {
			const runs: Array<Array<number>> = [[]]
			for (const i of indices) {
				if (tops[i] === null) {
					runs.push([])
				} else {
					runs.at(-1)?.push(i)
				}
			}
			area = runs
				.flatMap((r) => {
					if (r.length === 0) {
						return []
					}
					const topLine = linePath(
						r.map((i) => [position(i), tops[i] ?? 0] as const),
						curve,
					)
					const back = [...r].reverse()
					const baseLine =
						curve === "smooth"
							? monotonePath(back.map((i) => [position(i), baseOf(i)] as const)).replace(/^M/u, "L")
							: back.map((i) => `L${round(position(i))},${round(baseOf(i))}`).join("")
					return `${topLine}${baseLine}Z`
				})
				.join("")
		}
		const roomy = n <= plotWidth / 14
		const present = points.filter((p): p is readonly [number, number] => p !== null)
		// a reading with gaps on both sides has no line to sit on, so it gets a dot
		const lone = points.filter(
			(p, k): p is readonly [number, number] =>
				p !== null && (points[k - 1] ?? null) === null && (points[k + 1] ?? null) === null,
		)
		const dots =
			(props.markers === true && roomy) || present.length === 1
				? present
				: lone.length > 0
					? lone
					: undefined
		const last = [...points].reverse().find((p) => p !== null) ?? undefined
		marks.push({
			id: seriesDef.id,
			index: s,
			series: seriesDef,
			kind,
			line,
			...(area === undefined ? {} : { area }),
			...(dots === undefined ? {} : { dots }),
			end: kind === "line" && dots === undefined ? last : undefined,
			tops,
		})
	})
	return {
		width,
		height,
		left,
		right: plotRight,
		top,
		bottom: plotBottom,
		keys,
		xs,
		values,
		visible,
		unit,
		banded,
		band: band.size,
		position,
		yTicks,
		endTicks: endTickList,
		xTicks,
		zeroAt,
		marks,
		startTitle,
		endTitle,
		valueLabels,
	}
}

/** The x index under a point in the plot: the nearest point, or the band it's in. */
export const indexAt = (
	layout: Layout,
	horizontal: boolean,
	x: number,
	y: number,
): number | null => {
	const n = layout.keys.length
	if (n === 0) {
		return null
	}
	if (layout.banded) {
		const along = horizontal ? y - layout.top : x - layout.left
		const span = horizontal ? layout.bottom - layout.top : layout.right - layout.left
		return Math.max(0, Math.min(n - 1, Math.floor((along / span) * n)))
	}
	if (n === 1) {
		return 0
	}
	// positions rise with the index, so search them
	let lo = 0
	let hi = n - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (layout.position(mid) < x) {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	return lo > 0 && Math.abs(layout.position(lo - 1) - x) <= Math.abs(layout.position(lo) - x)
		? lo - 1
		: lo
}

export const formatOf = (props: ChartProps, s: ChartSeries | undefined) =>
	s?.format ??
	(props.type === "combo" && s?.axis === "end" ? props.endFormat : undefined) ??
	props.format

export const shapeOf = (props: ChartProps, s: ChartSeries): "box" | "line" | "dashed" => {
	const kind = props.type === "combo" ? (s.mark ?? "bar") : props.type
	return kind === "line" ? (s.line === "dashed" ? "dashed" : "line") : "box"
}

/** One series' value at an x, as a tooltip row reads it. */
export interface ReadingRow {
	readonly id: string
	readonly label: string
	readonly value: string
	readonly color: ChartColor | undefined
	readonly index: number
	readonly shape: "box" | "line" | "dashed"
}

/** The values at x index `i`, as tooltip rows and an announcement. */
export const readingAt = (props: ChartProps, layout: Layout, i: number) => {
	const locale = props.locale
	const percent = props.stacked === "percent" && (props.type === "area" || props.type === "bar")
	const title = formatX(layout.keys[i] ?? "", props.x ?? { kind: "category" }, layout.unit, locale)
	const total = layout.visible.reduce((sum, s) => sum + Math.abs(layout.values[s]?.[i] ?? 0), 0)
	const rows: Array<ReadingRow> = layout.visible.flatMap((s) => {
		const def = props.series[s]
		if (def === undefined) {
			return []
		}
		const y = layout.values[s]?.[i] ?? null
		const value = formatValue(y, formatOf(props, def), locale)
		return {
			id: def.id,
			label: def.label,
			value:
				percent && y !== null && total > 0
					? `${value} · ${formatValue(Math.abs(y) / total, { style: "percent" }, locale)}`
					: value,
			color: def.color,
			index: s,
			shape: shapeOf(props, def),
		} satisfies ReadingRow
	})
	// stacks read better with a total, when every series shares a format
	const showTotal = (props.stacked === "stacked" || percent) && rows.length > 1
	const sum = layout.visible.reduce((acc, s) => acc + (layout.values[s]?.[i] ?? 0), 0)
	return { title, rows, total: showTotal ? formatValue(sum, props.format, locale) : undefined }
}
