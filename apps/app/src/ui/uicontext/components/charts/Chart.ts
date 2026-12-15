import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, font, space, weight } from "../tokens.stylex.ts"
import { type ChartSeries, ChartX } from "./Data.ts"
import { formatValue, formatX } from "./Format.ts"
import { round } from "./Scale.ts"
import {
	ChartProps,
	chartLayout,
	formatOf,
	indexAt,
	type Layout,
	readingAt,
	shapeOf,
} from "./ChartLayout.ts"
import {
	Announce,
	ChartState,
	DataTable,
	fallbackWidth,
	frameStyles,
	keyHelp,
	Legend,
	type LegendEntry,
	navigationKeys,
	placeStyles,
	slotOf,
	stepFor,
	type TableData,
	tableLimit,
	Tooltip,
	TrackPlot,
} from "./Frame.ts"
import { labels, localeSource, withLocale } from "../Locale.ts"
import { chartLabels } from "../locale/en/chart.ts"
import { EnterNew } from "../EnterNew.ts"

const { t } = labels(chartLabels)

// Charts: line, area, bar and combo charts on one set of axes. The app owns the data and, if it
// wants, which series are hidden; the chart owns the reading: where the pointer or the keyboard is,
// and whether the table is showing.
//
//   Chart(h, { props: { type: "area", label: "Monthly recurring revenue", series, x: { kind: "time" },
//     format: { style: "currency", currency: "USD" } } })
//
// A static chart needs no `onEmit`; pass `only({ … })` for the events you handle.
//
// - Hover reads every series at the nearest x; bars highlight their band. Tap does the same on touch.
// - Focus the plot and use the arrow keys to step through points; each is announced. Enter selects.
// - The legend toggles series; colors stay with their series. "View as table" swaps in the numbers.
// - Lines and areas with more points than pixels draw the first, lowest, highest and last point of
//   each pixel column, so 10,000 points draw as fast as 1,000 and look the same.
//
// The geometry lives in ChartLayout.ts, which has no host, so a phone draws the same chart.

export { alignedTicks, chartLayout, ChartProps, ChartType } from "./ChartLayout.ts"

const ChartModel = /* @__PURE__ */ Schema.Struct({
	/** the plot's measured width; 0 before it's measured */
	width: Schema.Number,
	/** the x index being read */
	active: Schema.NullOr(Schema.Number),
	/** read with the keyboard, so it's announced */
	keyboard: Schema.Boolean,
	pointerX: Schema.Number,
	pointerY: Schema.Number,
	/** hidden series, when the app doesn't pass `hidden` */
	hidden: Schema.Array(Schema.String),
	table: Schema.Boolean,
})
type ChartModel = typeof ChartModel.Type

const ChartMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ResizedPlot: { width: Schema.Number },
	MovedPointer: { x: Schema.Number, y: Schema.Number },
	LeftPlot: {},
	PressedKey: { key: Schema.String },
	ClickedPlot: {},
	BlurredPlot: {},
	ClickedLegend: { id: Schema.String },
	ClickedShowAll: {},
	ClickedTableToggle: {},
	ClickedRetry: {},
})

export const ChartEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the x being read changed, by pointer or keyboard; null when reading stops */
	Highlighted: { x: Schema.NullOr(ChartX) },
	/** a click, a tap or Enter on a point */
	RequestedSelect: { x: ChartX },
	/** the legend asked to hide or show a series */
	RequestedToggle: { id: Schema.String, hidden: Schema.Boolean },
	RequestedRetry: {},
})
export type ChartEvents = typeof ChartEvents.Type

const hiddenOf = (props: ChartProps, model: ChartModel) => props.hidden ?? model.hidden

const tableOf = (props: ChartProps, layout: Layout, visibleTable: boolean): TableData => {
	const n = layout.keys.length
	const limit = visibleTable ? 1000 : tableLimit
	const from = Math.max(0, n - limit)
	const more =
		from > 0
			? ` Showing the latest ${new Intl.NumberFormat(props.locale).format(n - from)} of ${new Intl.NumberFormat(props.locale).format(n)} rows.`
			: ""
	return {
		caption: `${props.label}.${more}`,
		columns: [
			props.x?.label ?? (props.x?.kind === "time" ? "Date" : "Category"),
			...layout.visible.map((s) => props.series[s]?.label ?? ""),
		],
		rows: Array.from({ length: n - from }, (_, k) => {
			const i = from + k
			return {
				key: String(i),
				head: formatX(
					layout.keys[i] ?? "",
					props.x ?? { kind: "category" },
					layout.unit,
					props.locale,
				),
				cells: layout.visible.map((s) =>
					formatValue(
						layout.values[s]?.[i] ?? null,
						formatOf(props, props.series[s] as ChartSeries),
						props.locale,
					),
				),
			}
		}),
	}
}

const styles = stylex.create({
	axisTitle: { fill: color.muted, fontSize: font.xs, fontWeight: weight.medium },
	valueLabel: { fill: color.fg, fontSize: font.xs, fontVariantNumeric: "tabular-nums" },
	legendRow: { flexGrow: 1, minWidth: 0 },
	top: { flexWrap: "wrap", rowGap: space.xs },
})

const isEmpty = (props: ChartProps) =>
	props.series.every((s) => s.points.every((p) => p.y === null))

export const Chart = /* @__PURE__ */ Html.component({
	name: "Chart",
	props: ChartProps,
	model: ChartModel,
	message: ChartMessage,
	events: ChartEvents,
	reads: { locale: localeSource },
	// a measurement and a reading belong to the page as it was drawn, not to history
	restore: (model) => ({ ...model, width: 0, active: null, keyboard: false }),
}).make({
	init: () => ({
		width: 0,
		active: null,
		keyboard: false,
		pointerX: -1,
		pointerY: 0,
		hidden: [],
		table: false,
	}),
	update: {
		ResizedPlot: ($, { width }) => $.evolve({ width }),
		MovedPointer: ($, { x, y }) => {
			// the browser reports a resting pointer again when the page moves under it; that isn't the
			// reader taking over from the keyboard
			if ($.model.keyboard && x === $.model.pointerX && y === $.model.pointerY) return $.model
			const layout = chartLayout(
				withLocale($, $.props),
				$.model.width || fallbackWidth,
				hiddenOf($.props, $.model),
			)
			const inside = x >= layout.left - 8 && x <= layout.right + 8 && y >= 0 && y <= layout.height
			const active = inside
				? indexAt(layout, $.props.horizontal === true && $.props.type === "bar", x, y)
				: null
			const step = $.evolve({ active, keyboard: false, pointerX: x, pointerY: y })
			return active === $.model.active
				? step
				: step.emit(
						ChartEvents.Highlighted({ x: active === null ? null : (layout.keys[active] ?? null) }),
					)
		},
		LeftPlot: ($) =>
			$.model.active === null || $.model.keyboard
				? $.model
				: $.evolve({ active: null }).emit(ChartEvents.Highlighted({ x: null })),
		BlurredPlot: ($) =>
			$.model.active === null
				? $.model
				: $.evolve({ active: null, keyboard: false }).emit(ChartEvents.Highlighted({ x: null })),
		PressedKey: ($, { key }) => {
			const layout = chartLayout(
				withLocale($, $.props),
				$.model.width || fallbackWidth,
				hiddenOf($.props, $.model),
			)
			const n = layout.keys.length
			if (key === "Escape")
				return $.model.active === null
					? $.model
					: $.evolve({ active: null, keyboard: false }).emit(ChartEvents.Highlighted({ x: null }))
			if (key === "Enter" || key === " ") {
				const x = $.model.active === null ? undefined : layout.keys[$.model.active]
				return x === undefined ? $.model : $.emit(ChartEvents.RequestedSelect({ x }))
			}
			const sideways = $.props.horizontal === true && $.props.type === "bar"
			const next = stepFor(key, $.model.active, n, sideways ? "y" : "x")
			if (next === undefined) return $.model
			return $.evolve({ active: next, keyboard: true }).emit(
				ChartEvents.Highlighted({ x: layout.keys[next] ?? null }),
			)
		},
		ClickedPlot: ($) => {
			const layout = chartLayout(
				withLocale($, $.props),
				$.model.width || fallbackWidth,
				hiddenOf($.props, $.model),
			)
			const x = $.model.active === null ? undefined : layout.keys[$.model.active]
			return x === undefined ? $.model : $.emit(ChartEvents.RequestedSelect({ x }))
		},
		ClickedLegend: ($, { id }) => {
			const hidden = hiddenOf($.props, $.model)
			const hide = !hidden.includes(id)
			const event = ChartEvents.RequestedToggle({ id, hidden: hide })
			if ($.props.hidden !== undefined) return $.emit(event)
			return $.evolve({
				hidden: hide ? [...hidden, id] : hidden.filter((h) => h !== id),
				active: null,
			}).emit(event)
		},
		ClickedShowAll: ($) => {
			const hidden = hiddenOf($.props, $.model)
			if ($.props.hidden !== undefined) {
				return hidden.reduce(
					(step, id) => step.emit(ChartEvents.RequestedToggle({ id, hidden: false })),
					$.evolve({}),
				)
			}
			return hidden.reduce(
				(step, id) => step.emit(ChartEvents.RequestedToggle({ id, hidden: false })),
				$.evolve({ hidden: [] }),
			)
		},
		ClickedTableToggle: ($) => $.evolve({ table: (t) => !t, active: null }),
		ClickedRetry: ($) => $.emit(ChartEvents.RequestedRetry()),
	},
	view: (h, model) => {
		const props = h.props
		const hidden = hiddenOf(props, model)
		const width = model.width || fallbackWidth
		const status = props.status ?? "ready"
		const empty = isEmpty(props)
		const allHidden =
			!empty && props.series.length > 0 && props.series.every((s) => hidden.includes(s.id))
		const showLegend =
			(props.legend ?? props.series.length > 1) && (status === "ready" || status === "refreshing")
		const height = props.height ?? 240
		const horizontal = props.type === "bar" && props.horizontal === true
		const state = ChartState(h, {
			status,
			height,
			empty,
			emptyText: props.empty ?? t(h, "chart.noDataForThis"),
			error: props.error,
			retry: ChartMessage.ClickedRetry(),
			allHidden: allHidden ? ChartMessage.ClickedShowAll() : undefined,
		})
		const ready = state === undefined
		const layout = ready ? chartLayout(withLocale(h, props), width, hidden) : undefined
		const legendEntries: ReadonlyArray<LegendEntry> = props.series.map((s, index) => ({
			id: s.id,
			label: s.label,
			color: s.color,
			index,
			shape: shapeOf(props, s),
			hidden: hidden.includes(s.id),
		}))
		const canToggle =
			props.tableToggle !== false && status !== "loading" && status !== "error" && !empty
		const top =
			(showLegend || canToggle) &&
			h.div.attrs(sx(frameStyles.top, styles.top)).children(
				showLegend
					? Legend(h, {
							label: t(h, "chart.labelSeries", { label: props.label }),
							entries: legendEntries,
							toggle: (id) => ChartMessage.ClickedLegend({ id }),
							style: styles.legendRow,
						})
					: h.span,
				canToggle &&
					h.button
						.attrs({
							type: "button",
							"aria-pressed": `${model.table}`,
							...sx(frameStyles.tableToggle),
						})
						.on("click", ChartMessage.ClickedTableToggle())
						.children(model.table ? t(h, "chart.viewAsChart") : t(h, "chart.viewAsTable")),
			)
		if (layout === undefined || state !== undefined) {
			return h.figure
				.attrs({
					"aria-label": props.label,
					"aria-busy": `${status === "loading"}`,
					...sx(frameStyles.root),
				})
				.children(top, state)
		}
		const reading =
			model.active === null || model.active >= layout.keys.length
				? undefined
				: readingAt(withLocale(h, props), layout, model.active)
		const active = reading === undefined ? null : model.active
		const announcement =
			reading !== undefined && model.keyboard
				? `${reading.title}: ${reading.rows.map((r) => `${r.label} ${r.value}`).join(", ")}${reading.total === undefined ? "" : `, total ${reading.total}`}. ${(active ?? 0) + 1} of ${layout.keys.length}.`
				: ""
		if (model.table) {
			return h.figure
				.attrs({ "aria-label": props.label, ...sx(frameStyles.root) })
				.children(top, DataTable(h, tableOf(withLocale(h, props), layout, true), true))
		}

		const svg = drawPlot(h, props, layout, active, horizontal)
		const tip =
			reading !== undefined &&
			active !== null &&
			(() => {
				const along = layout.position(active)
				const topOfActive = Math.min(
					...layout.marks.map((m) => m.tops[active] ?? Number.POSITIVE_INFINITY),
				)
				if (horizontal) {
					const end = Math.max(...layout.marks.map((m) => m.tops[active] ?? layout.left))
					return Tooltip(h, {
						x: Math.min(end, layout.right),
						y: Math.max(0, along - 20),
						width: layout.width,
						title: reading.title,
						rows: reading.rows,
						total: reading.total,
					})
				}
				const y =
					model.keyboard || !Number.isFinite(model.pointerY)
						? Number.isFinite(topOfActive)
							? topOfActive
							: layout.top
						: model.pointerY
				return Tooltip(h, {
					x: along,
					y: Math.max(0, Math.min(y - 16, layout.bottom - 72)),
					width: layout.width,
					title: reading.title,
					rows: reading.rows,
					total: reading.total,
				})
			})()
		return h.figure
			.attrs({
				"aria-label": props.label,
				"aria-busy": `${status === "refreshing"}`,
				...sx(frameStyles.root),
			})
			.children(
				top,
				h.div
					.attrs({
						tabindex: "0",
						role: "application",
						"aria-roledescription": t(h, "chart.chart"),
						"aria-label": `${props.label}. ${keyHelp}`,
						...sx(
							frameStyles.plot,
							placeStyles.box(`${height}px`),
							status === "refreshing" && frameStyles.busy,
						),
					})
					.onMount(
						TrackPlot({}).pipe(
							Mount.map((event) =>
								event._tag === "Resized"
									? ChartMessage.ResizedPlot({ width: event.width })
									: event._tag === "Moved"
										? ChartMessage.MovedPointer({ x: event.x, y: event.y })
										: ChartMessage.LeftPlot(),
							),
						),
					)
					.on(
						"keydown",
						({ key }) =>
							navigationKeys.has(key) ||
							key === "Enter" ||
							key === " " ||
							(key === "Escape" && active !== null)
								? ChartMessage.PressedKey({ key })
								: undefined,
						{ preventDefault: true },
					)
					.on("click", ChartMessage.ClickedPlot())
					.on("blur", ChartMessage.BlurredPlot())
					.children(svg, tip),
				Announce(h, announcement),
				DataTable(h, tableOf(withLocale(h, props), layout, false), false),
			)
	},
})

const text = <M>(
	h: Html.H<M>,
	x: number,
	y: number,
	label: string,
	anchor: "start" | "middle" | "end",
	style: ReadonlyArray<Style>,
) =>
	h.svgText
		.attrs({
			x: String(round(x)),
			y: String(round(y)),
			"text-anchor": anchor,
			...sx(frameStyles.tick, ...style),
		})
		.children(label)

const drawPlot = <M>(
	h: Html.H<M>,
	props: ChartProps,
	layout: Layout,
	active: number | null,
	horizontal: boolean,
) => {
	const { left, right, top, bottom, width, height } = layout
	const measured = width !== fallbackWidth
	const grid = layout.yTicks.map((tick) =>
		horizontal
			? h.line
					.key(`g${tick.label}`)
					.attrs({
						x1: String(round(tick.at) + 0.5),
						x2: String(round(tick.at) + 0.5),
						y1: String(top),
						y2: String(bottom),
						...sx(tick.zero ? frameStyles.axis : frameStyles.grid),
					})
			: h.line
					.key(`g${tick.label}`)
					.attrs({
						x1: String(left),
						x2: String(right),
						y1: String(Math.round(tick.at) + 0.5),
						y2: String(Math.round(tick.at) + 0.5),
						...sx(tick.zero ? frameStyles.axis : frameStyles.grid),
					}),
	)
	const valueLabels = layout.yTicks.map((tick) =>
		horizontal
			? text(h, tick.at, height - 6, tick.label, "middle", [])
			: text(h, left - 8, tick.at + 4, tick.label, "end", []),
	)
	const endLabels = layout.endTicks.map((tick) =>
		text(h, right + 8, tick.at + 4, tick.label, "start", []),
	)
	const categoryLabels = layout.xTicks.map((tick) =>
		horizontal
			? text(h, left - 8, tick.at + 4, tick.label, "end", [
					active !== null && layout.position(active) === tick.at && frameStyles.tickStrong,
				])
			: text(h, tick.at, height - 8, tick.label, tick.anchor, []),
	)
	const wash =
		active !== null &&
		layout.banded &&
		(horizontal
			? h.rect.attrs({
					x: String(left - 4),
					y: String(round(layout.position(active) - layout.band / 2)),
					width: String(round(right - left + 8)),
					height: String(round(layout.band)),
					rx: "4",
					...sx(frameStyles.band),
				})
			: h.rect.attrs({
					x: String(round(layout.position(active) - layout.band / 2)),
					y: String(top),
					width: String(round(layout.band)),
					height: String(bottom - top),
					rx: "4",
					...sx(frameStyles.band),
				}))
	const cursor =
		active !== null &&
		!layout.banded &&
		h.line.attrs({
			x1: String(Math.round(layout.position(active)) + 0.5),
			x2: String(Math.round(layout.position(active)) + 0.5),
			y1: String(top),
			y2: String(bottom),
			...sx(frameStyles.cursor),
		})
	const thin = layout.marks.filter((m) => m.kind !== "bar").length > 3
	const areas = layout.marks
		.filter((m) => m.area !== undefined)
		.map((m) =>
			h.path
				.key(`a${m.id}`)
				.attrs({
					d: m.area ?? "",
					...sx(
						slotOf(m.series.color, m.index),
						frameStyles.area,
						props.stacked !== undefined && props.stacked !== "none" && frameStyles.areaStacked,
					),
				}),
		)
	const bars = layout.marks
		.filter((m) => m.bars !== undefined)
		.map((m) =>
			h.g
				.key(`b${m.id}`)
				.attrs(sx(slotOf(m.series.color, m.index), frameStyles.enterFade))
				.children(
					...(m.bars ?? []).map((bar) =>
						h.path
							.key(String(bar.key))
							.attrs({
								d: bar.d,
								...sx(frameStyles.bar, active !== null && bar.key !== active && frameStyles.barDim),
							}),
					),
				),
		)
	const lines = layout.marks
		.filter((m) => m.line !== undefined)
		.map((m) =>
			h.g
				.key(`l${m.id}`)
				.attrs(sx(slotOf(m.series.color, m.index)))
				.children(
					h.path.attrs({
						d: m.line ?? "",
						...sx(
							frameStyles.line,
							thin && frameStyles.lineThin,
							m.series.line === "dashed" && frameStyles.dashed,
						),
					}),
					...(m.dots ?? []).map(([x, y], i) =>
						h.circle
							.key(String(i))
							.attrs({
								cx: String(round(x)),
								cy: String(round(y)),
								r: "3.5",
								...sx(frameStyles.marker),
							}),
					),
					m.end !== undefined &&
						active === null &&
						h.circle
							.key("end")
							.attrs({
								cx: String(round(m.end[0])),
								cy: String(round(m.end[1])),
								r: "3.5",
								...sx(frameStyles.marker),
							}),
				),
		)
	const hoverDots =
		active === null
			? []
			: layout.marks
					.filter((m) => m.kind !== "bar")
					.flatMap((m) => {
						const y = m.tops[active]
						return y === null || y === undefined
							? []
							: [
									h.circle
										.key(`h${m.id}`)
										.attrs({
											cx: String(round(layout.position(active))),
											cy: String(round(y)),
											r: "4.5",
											...sx(slotOf(m.series.color, m.index), frameStyles.dot),
										}),
								]
					})
	const tipValues = layout.valueLabels.map((label) =>
		h.svgText
			.key(label.key)
			.attrs({ x: String(round(label.x)), y: String(round(label.y + 4)), ...sx(styles.valueLabel) })
			.children(label.text),
	)
	const titles = [
		layout.startTitle !== undefined &&
			layout.startTitle !== "" &&
			text(h, 0, 12, layout.startTitle, "start", [styles.axisTitle]),
		layout.endTitle !== undefined &&
			layout.endTitle !== "" &&
			text(h, width, 12, layout.endTitle, "end", [styles.axisTitle]),
	]
	return (
		h.svg
			.attrs({
				"aria-hidden": "true",
				// the plot runs left to right in every direction, so "start" and "end" anchor its labels the same way
				direction: "ltr",
				width: measured ? String(width) : "100%",
				height: String(height),
				...(measured
					? { viewBox: `0 0 ${width} ${height}` }
					: { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none" }),
				...sx(frameStyles.svg),
			})
			// the chart shows at rest when drawn; a series shown later fades in
			.onMount(EnterNew({ key: "" }))
			.children(
				h.g.children(...grid),
				wash,
				...bars,
				h.g.attrs(sx(frameStyles.enterDraw)).children(...areas, ...lines),
				cursor,
				...hoverDots,
				...tipValues,
				h.g.children(...valueLabels, ...endLabels, ...categoryLabels, ...titles),
			)
	)
}
