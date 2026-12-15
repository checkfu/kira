import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color } from "../tokens.stylex.ts"
import { series } from "./chart.stylex.ts"
import type { ChartColor, ChartFormat } from "./Data.ts"
import { slotOf } from "./Frame.ts"
import { formatValue } from "./Format.ts"
import { round } from "./Scale.ts"
import { labels, localeOf, localeSource } from "../Locale.ts"
import { sparklineLabels } from "../locale/en/sparkline.ts"

const { t } = labels(sparklineLabels)

// Sparkline: a trend the size of a word, beside a number or in a table cell. It has no axes and
// no hover: the number next to it says what matters, and its accessible name says the rest ("from
// 1,204 to 1,388, low 1,150, high 1,402").
//
// It stretches to any width without blurring: the line is drawn in a box that scales, with a stroke
// that doesn't, and the dots are placed over it in the page's own pixels.

export interface SparklineOptions {
	readonly values: ReadonlyArray<number | null>
	/** what it shows, for its accessible name: "Signups, last 12 weeks" */
	readonly label: string
	readonly format?: ChartFormat | undefined
	/** pixels, or "fill" to take its container's width. 96 by default */
	readonly width?: number | "fill" | undefined
	/** pixels; 24 by default */
	readonly height?: number | undefined
	/** a soft fill under the line */
	readonly area?: boolean | undefined
	/** dots on the lowest and highest values */
	readonly extremes?: boolean | undefined
	readonly color?: ChartColor | undefined
	readonly locale?: string | undefined
	readonly style?: Style
}

const styles = stylex.create({
	root: { position: "relative", display: "inline-block", flexShrink: 0, verticalAlign: "middle" },
	fill: { display: "block", inlineSize: "100%" },
	size: (width: string, height: string) => ({ inlineSize: width, blockSize: height }),
	inner: { position: "absolute", inset: 3 },
	svg: {
		position: "absolute",
		inset: 0,
		inlineSize: "100%",
		blockSize: "100%",
		overflow: "visible",
	},
	line: {
		fill: "none",
		stroke: series.color,
		strokeWidth: 1.5,
		strokeLinejoin: "round",
		strokeLinecap: "round",
		vectorEffect: "non-scaling-stroke",
	},
	area: { fill: series.color, fillOpacity: 0.12, stroke: "none" },
	dot: {
		position: "absolute",
		inlineSize: 6,
		blockSize: 6,
		// eslint-disable-next-line no-restricted-syntax -- a point on the chart's x axis, which runs left to right
		marginLeft: -3,
		marginBlockStart: -3,
		borderRadius: "50%",
		backgroundColor: series.color,
		boxShadow: `0 0 0 1.5px ${color.panel}`,
	},
	// fixed shape: half the dot, so it centers on its point
	// eslint-disable-next-line no-restricted-syntax -- a point on the chart's x axis, which runs left to right
	extreme: {
		inlineSize: 4,
		blockSize: 4,
		marginLeft: -2,
		marginBlockStart: -2,
		backgroundColor: color.muted,
	},
	// eslint-disable-next-line no-restricted-syntax -- a point on the chart's x axis, which runs left to right
	at: (left: string, top: string) => ({ left, insetBlockStart: top }),
})

const pct = (n: number) => `${round(n * 100)}%`

/** A word-sized trend line, its latest value marked, and optionally its low and high. */
export const Sparkline = <M>(h: Html.H<M>, options: SparklineOptions) => {
	const values = options.values
	const present = values
		.map((v, i) => [i, v] as const)
		.filter((p): p is readonly [number, number] => p[1] !== null && Number.isFinite(p[1]))
	const width = options.width ?? 96
	const height = options.height ?? 24
	const box =
		width === "fill"
			? sx(styles.root, styles.fill, styles.size("100%", `${height}px`), options.style)
			: sx(styles.root, styles.size(`${width}px`, `${height}px`), options.style)
	const format = options.format
	const locale = localeOf(h, options.locale)
	if (present.length === 0)
		return h.span.attrs({
			role: "img",
			"aria-label": t(h, "sparkline.labelNoData", { label: options.label }),
			...box,
		})
	const ys = present.map(([, v]) => v)
	const lo = Math.min(...ys)
	const hi = Math.max(...ys)
	const n = values.length
	const xOf = (i: number) => (n <= 1 ? 0.5 : i / (n - 1))
	const yOf = (v: number) => (hi === lo ? 0.5 : 1 - (v - lo) / (hi - lo))
	const W = 1000
	const H = 1000
	let d = ""
	let run = 0
	values.forEach((v, i) => {
		if (v === null || !Number.isFinite(v)) {
			run = 0
			return
		}
		d += `${run === 0 ? "M" : "L"}${round(xOf(i) * W)},${round(yOf(v) * H)}`
		run++
	})
	const first = present[0] ?? [0, 0]
	const last = present[present.length - 1] ?? first
	const area =
		options.area === true && present.length > 1
			? `${d}L${round(xOf(last[0]) * W)},${H}L${round(xOf(first[0]) * W)},${H}Z`
			: undefined
	const lowAt = present.find(([, v]) => v === lo) ?? first
	const highAt = present.find(([, v]) => v === hi) ?? first
	const dot = (key: string, [i, v]: readonly [number, number], extreme: boolean) =>
		h.span
			.key(key)
			.attrs(sx(styles.dot, extreme && styles.extreme, styles.at(pct(xOf(i)), pct(yOf(v)))))
	const text = `${options.label}: from ${formatValue(first[1], format, locale)} to ${formatValue(last[1], format, locale)}, low ${formatValue(lo, format, locale)}, high ${formatValue(hi, format, locale)}.`
	return h.span.attrs({ role: "img", "aria-label": text, ...box }).children(
		// the line sits 3px inside the box, so the dots at its ends aren't clipped
		h.span
			.attrs(sx(slotOf(options.color, 0), styles.inner))
			.children(
				h.svg
					.attrs({
						viewBox: `0 0 ${W} ${H}`,
						preserveAspectRatio: "none",
						"aria-hidden": "true",
						...sx(styles.svg),
					})
					.children(
						area !== undefined && h.path.attrs({ d: area, ...sx(styles.area) }),
						h.path.attrs({ d, ...sx(styles.line) }),
					),
				options.extremes === true && hi !== lo && dot("low", lowAt, true),
				options.extremes === true && hi !== lo && dot("high", highAt, true),
				dot("last", last, false),
			),
	)
}
