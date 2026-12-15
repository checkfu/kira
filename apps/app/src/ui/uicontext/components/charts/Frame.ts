import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { sx, visuallyHidden } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	weight,
	family,
} from "../tokens.stylex.ts"
import { chart, series } from "./chart.stylex.ts"
import { quietTheme, slotThemes } from "./slots.ts"
import type { ChartColor, ChartStatus } from "./Data.ts"
import { labels, localeSource } from "../Locale.ts"
import { frameLabels } from "../locale/en/frame.ts"

const { t } = labels(frameLabels)

// What every chart shares: measuring its box and following the pointer, the legend, the tooltip,
// the table twin, the loading, empty and failed states, keyboard steps and the entry motion.

// ---------------------------------------------------------------------------
// Measuring and the pointer
// ---------------------------------------------------------------------------

/** What the plot's mount reports: its size, and where the pointer is inside it. */
export const PlotEvent = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Resized", { width: Schema.Number, height: Schema.Number }),
	Schema.TaggedStruct("Moved", { x: Schema.Number, y: Schema.Number, touch: Schema.Boolean }),
	Schema.TaggedStruct("Left", {}),
])
export type PlotEvent = typeof PlotEvent.Type

/**
 * Watch the plot: its size through a ResizeObserver, and the pointer's position inside it, at most
 * once a frame. A touch keeps its tooltip after the finger lifts; a mouse leaving clears it.
 */
export const TrackPlot = /* @__PURE__ */ Mount.makeStream(
	"Chart.TrackPlot",
	{ args: {} },
	(node: HTMLElement) =>
		Stream.callback<PlotEvent>(
			Effect.fnUntraced(function* (queue) {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						let frame = 0
						let latest: PointerEvent | null = null
						const send = () => {
							frame = 0
							if (latest === null) {
								return
							}
							const box = node.getBoundingClientRect()
							Queue.offerUnsafe(queue, {
								_tag: "Moved",
								x: latest.clientX - box.left,
								y: latest.clientY - box.top,
								touch: latest.pointerType === "touch",
							})
							latest = null
						}
						const move = (event: PointerEvent) => {
							latest = event
							if (frame === 0) {
								frame = requestAnimationFrame(send)
							}
						}
						const leave = (event: PointerEvent) => {
							if (event.pointerType === "touch") {
								return
							}
							if (frame !== 0) {
								cancelAnimationFrame(frame)
							}
							frame = 0
							latest = null
							Queue.offerUnsafe(queue, { _tag: "Left" })
						}
						let last = { width: -1, height: -1 }
						const resize = new ResizeObserver(([entry]) => {
							if (entry === undefined) {
								return
							}
							const width = Math.round(entry.contentRect.width)
							const height = Math.round(entry.contentRect.height)
							if (width === last.width && height === last.height) {
								return
							}
							last = { width, height }
							Queue.offerUnsafe(queue, { _tag: "Resized", width, height })
						})
						resize.observe(node)
						node.addEventListener("pointermove", move)
						node.addEventListener("pointerdown", move)
						node.addEventListener("pointerleave", leave)
						return () => {
							resize.disconnect()
							if (frame !== 0) {
								cancelAnimationFrame(frame)
							}
							node.removeEventListener("pointermove", move)
							node.removeEventListener("pointerdown", move)
							node.removeEventListener("pointerleave", leave)
						}
					}),
					(stop) => Effect.sync(stop),
				)
			}),
		),
)

/** Measure a box once it's drawn and whenever it changes size. */
export const MeasureBox = /* @__PURE__ */ Mount.makeStream(
	"Chart.MeasureBox",
	{ args: {} },
	(node: HTMLElement) =>
		Stream.callback<number>(
			Effect.fnUntraced(function* (queue) {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const resize = new ResizeObserver(([entry]) => {
							if (entry !== undefined) {
								Queue.offerUnsafe(queue, Math.round(entry.contentRect.width))
							}
						})
						resize.observe(node)
						return resize
					}),
					(resize) => Effect.sync(() => resize.disconnect()),
				)
			}),
		),
)

/** The width a chart draws at before it has measured itself: on the server, and for one frame. */
export const fallbackWidth = 640

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const slots = slotThemes

/** The slot theme for a series: its own color, or its place in the list, never its rank among what's shown. */
export const slotOf = (chosen: ChartColor | undefined, index: number) =>
	chosen === "quiet" ? quietTheme : (slots[((chosen ?? index + 1) - 1) % slots.length] ?? slots[0])

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------

/** The next point for a key, or undefined when the key doesn't move. Page keys jump a tenth. */
export const stepFor = (
	key: string,
	at: number | null,
	count: number,
	axis: "x" | "y" = "x",
): number | undefined => {
	if (count === 0) {
		return undefined
	}
	const current = at ?? -1
	const page = Math.max(1, Math.round(count / 10))
	// physical arrows: the x axis runs left to right in every direction, so Right is later on the chart
	const forward = axis === "x" ? "ArrowRight" : "ArrowDown"
	const back = axis === "x" ? "ArrowLeft" : "ArrowUp"
	switch (key) {
		case forward:
			return Math.min(count - 1, current + 1)
		case back:
			return at === null ? count - 1 : Math.max(0, current - 1)
		case "Home":
			return 0
		case "End":
			return count - 1
		case "PageDown":
			return Math.min(count - 1, current + page)
		case "PageUp":
			return at === null ? 0 : Math.max(0, current - page)
		default:
			return undefined
	}
}

export const navigationKeys = new Set([
	"ArrowRight",
	"ArrowLeft",
	"ArrowUp",
	"ArrowDown",
	"Home",
	"End",
	"PageUp",
	"PageDown",
])

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const draw = stylex.keyframes({
	from: { clipPath: "inset(0 100% 0 0)" },
	to: { clipPath: "inset(0 0 0 0)" },
})
const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } })
const pulse = stylex.keyframes({ "0%, 100%": { opacity: 0.5 }, "50%": { opacity: 1 } })

export const frameStyles = stylex.create({
	root: {
		containerType: "inline-size",
		// a size container can't take its width from its content, so it fills its parent
		inlineSize: "100%",
		margin: 0,
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minWidth: 0,
		color: color.fg,
		fontFamily: family.sans,
		fontSize: font.sm,
	},
	top: {
		display: "flex",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: space.md,
		minWidth: 0,
	},
	plot: {
		position: "relative",
		minWidth: 0,
		borderRadius: corner.tag,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		// a horizontal drag reads the chart; a vertical one still scrolls the page
		touchAction: "pan-y",
		userSelect: "none",
		WebkitTapHighlightColor: "transparent",
		transitionProperty: "opacity",
		transitionDuration: motion.base,
	},
	busy: { opacity: 0.55 },
	svg: { display: "block", overflow: "visible", inlineSize: "100%" },
	/** a line or area revealing left to right; reduced motion fades it in instead */
	enterDraw: {
		animationName: { default: draw, "@media (prefers-reduced-motion: reduce)": fade },
		animationDuration: {
			default: motion.slow,
			"@media (prefers-reduced-motion: reduce)": motion.slow,
		},
		animationTimingFunction: motion.easeOut,
		animationFillMode: "both",
	},
	enterFade: {
		animationName: fade,
		animationDuration: motion.slow,
		animationTimingFunction: motion.easeOut,
		animationFillMode: "both",
	},
	grid: { stroke: chart.grid, strokeWidth: 1, shapeRendering: "crispEdges" },
	axis: { stroke: chart.axis, strokeWidth: 1, shapeRendering: "crispEdges" },
	tick: {
		fill: color.muted,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		fontFamily: family.sans,
	},
	tickStrong: { fill: color.fg },
	// the cursor line sits behind the marks it crosses
	cursor: {
		stroke: color.muted,
		strokeWidth: 1,
		opacity: 0.5,
		shapeRendering: "crispEdges",
		pointerEvents: "none",
	},
	band: { fill: color.hover, pointerEvents: "none" },
	line: {
		fill: "none",
		stroke: series.color,
		strokeWidth: 2,
		strokeLinejoin: "round",
		strokeLinecap: "round",
	},
	lineThin: { strokeWidth: 1.5 },
	dashed: { strokeDasharray: "5 4" },
	area: { fill: series.color, fillOpacity: 0.12, stroke: "none" },
	areaStacked: { fillOpacity: 0.22 },
	bar: { fill: series.color },
	barDim: { opacity: 0.45 },
	marker: { fill: series.color, stroke: color.panel, strokeWidth: 2 },
	dot: { fill: series.color, stroke: color.panel, strokeWidth: 2, pointerEvents: "none" },
	tipLayer: { position: "absolute", inset: 0, pointerEvents: "none" },
	tip: {
		position: "absolute",
		zIndex: 2,
		display: "grid",
		gap: space.xs,
		minInlineSize: 140,
		maxInlineSize: "min(280px, 80cqi)",
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: `calc(${corner.popover} - 4px)`,
		backgroundColor: color.overlay,
		boxShadow: `0 0 0 ${stroke.hairline} ${color.line}, ${elevation.menu}`,
		fontSize: font.sm,
		pointerEvents: "none",
		whiteSpace: "nowrap",
	},
	tipAfter: { transform: "translate(12px, 0)" },
	tipBefore: { transform: "translate(calc(-100% - 12px), 0)" },
	tipTitle: {
		margin: 0,
		color: color.muted,
		fontSize: font.xs,
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	tipRows: {
		display: "grid",
		gridTemplateColumns: "auto auto auto",
		columnGap: space.md,
		rowGap: space.xxs,
		alignItems: "center",
		margin: 0,
		padding: 0,
	},
	tipValue: { fontWeight: weight.semibold, fontVariantNumeric: "tabular-nums", textAlign: "end" },
	tipName: { color: color.muted, overflow: "hidden", textOverflow: "ellipsis" },
	tipTotal: {
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		paddingTop: space.xs,
		marginTop: space.xxs,
	},
	key: {
		display: "block",
		inlineSize: 12,
		blockSize: 2,
		borderRadius: `calc(${corner.tag} - 5px)`,
		backgroundColor: series.color,
		flexShrink: 0,
	},
	keyDashed: {
		backgroundColor: "transparent",
		backgroundImage: `linear-gradient(to right, ${series.color} 0 4px, transparent 4px 6px, ${series.color} 6px)`,
	},
	keyEmpty: { backgroundColor: "transparent" },
	legend: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xxs,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minWidth: 0,
	},
	legendItem: {
		minWidth: 0,
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minBlockSize: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		maxInlineSize: "100%",
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, color, transform",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	legendEntry: { display: "flex", minWidth: 0, maxInlineSize: "100%" },
	legendStatic: { cursor: "default", transform: "none" },
	legendOff: { color: color.faint },
	legendLabel: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	legendValue: { color: color.muted, fontVariantNumeric: "tabular-nums" },
	swatch: {
		inlineSize: 10,
		blockSize: 10,
		borderRadius: `calc(${corner.tag} - 3px)`,
		backgroundColor: series.color,
		flexShrink: 0,
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
	},
	swatchLine: { inlineSize: 14, blockSize: 2, borderRadius: `calc(${corner.tag} - 5px)` },
	swatchOff: {
		backgroundColor: "transparent",
		boxShadow: `inset 0 0 0 1.5px ${series.color}`,
		opacity: 0.7,
	},
	swatchLineOff: { opacity: 0.35 },
	tableToggle: {
		marginInlineStart: "auto",
		flexShrink: 0,
		minBlockSize: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		cursor: "pointer",
		whiteSpace: "nowrap",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, transform",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	tableWrap: {
		overflow: "auto",
		overscrollBehavior: "contain",
		maxBlockSize: 360,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
	},
	table: {
		inlineSize: "100%",
		borderCollapse: "collapse",
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
	},
	caption: {
		textAlign: "start",
		paddingBlock: space.sm,
		paddingInline: space.md,
		color: color.muted,
		fontSize: font.xs,
	},
	th: {
		position: "sticky",
		top: 0,
		paddingBlock: space.sm,
		paddingInline: space.md,
		backgroundColor: color.raised,
		color: color.muted,
		fontWeight: weight.medium,
		textAlign: "end",
		whiteSpace: "nowrap",
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	thFirst: { textAlign: "start" },
	td: {
		paddingBlock: space.xs,
		paddingInline: space.md,
		textAlign: "end",
		whiteSpace: "nowrap",
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	rowHead: {
		textAlign: "start",
		fontWeight: weight.regular,
		color: color.fg,
		whiteSpace: "normal",
		overflowWrap: "anywhere",
		minInlineSize: 120,
	},
	state: {
		display: "grid",
		placeItems: "center",
		alignContent: "center",
		gap: space.sm,
		paddingInline: space.xl,
		textAlign: "center",
		borderRadius: corner.control,
		color: color.muted,
		fontSize: font.sm,
	},
	stateTitle: { margin: 0, color: color.fg, fontWeight: weight.medium },
	stateText: { margin: 0, maxInlineSize: "42ch", lineHeight: leading.body },
	skeleton: {
		position: "absolute",
		inset: 0,
		borderRadius: corner.control,
		backgroundImage: `linear-gradient(to top, ${chart.grid} 1px, transparent 1px)`,
		backgroundSize: "100% 25%",
		animationName: { default: pulse, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: motion.pulse,
		animationIterationCount: "infinite",
		animationTimingFunction: motion.easeInOut,
	},
	stateButton: {
		minBlockSize: {
			default: `calc(${density.control} - 2px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.lg,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: corner.control,
		backgroundColor: {
			default: color.panel,
			"@media (hover: hover) and (pointer: fine)": { default: color.panel, ":hover": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		cursor: "pointer",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, transform",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	stateDanger: { color: color.danger },
})

export const placeStyles = stylex.create({
	box: (height: string) => ({ blockSize: height }),
	// eslint-disable-next-line no-restricted-syntax -- a point on the chart's x axis, which runs left to right
	at: (left: string, top: string) => ({ left, insetBlockStart: top }),
})

const px = (n: number) => `${Math.round(n)}px`

// ---------------------------------------------------------------------------
// Legend
// ---------------------------------------------------------------------------

export interface LegendEntry {
	readonly id: string
	readonly label: string
	readonly color: ChartColor | undefined
	readonly index: number
	readonly shape: "box" | "line" | "dashed"
	readonly hidden: boolean
	/** a value to show beside the name: a slice's share */
	readonly value?: string | undefined
}

/**
 * The series, each a toggle: pressing one hides or shows it, and the rest keep their colors. With
 * `toggle` left out the legend only names them.
 */
export const Legend = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly entries: ReadonlyArray<LegendEntry>
		readonly toggle?: ((id: string) => M) | undefined
		readonly style?: Style
	},
) =>
	h.ul.attrs({ "aria-label": options.label, ...sx(frameStyles.legend, options.style) }).children(
		...options.entries.map((entry) => {
			const swatch = h.span.attrs({
				"aria-hidden": "true",
				...sx(
					slotOf(entry.color, entry.index),
					frameStyles.swatch,
					entry.shape !== "box" && frameStyles.swatchLine,
					entry.shape === "dashed" && frameStyles.keyDashed,
					entry.hidden &&
						(entry.shape === "box" ? frameStyles.swatchOff : frameStyles.swatchLineOff),
				),
			})
			const content = [
				swatch,
				h.span.attrs(sx(frameStyles.legendLabel)).children(entry.label),
				entry.value !== undefined &&
					h.span.attrs(sx(frameStyles.legendValue)).children(entry.value),
			]
			const toggle = options.toggle
			return h.li
				.key(entry.id)
				.attrs(sx(frameStyles.legendEntry))
				.children(
					toggle === undefined
						? h.span
								.attrs(sx(frameStyles.legendItem, frameStyles.legendStatic))
								.children(...content)
						: h.button
								.attrs({
									type: "button",
									"aria-pressed": `${!entry.hidden}`,
									title: entry.hidden
										? t(h, "frame.showLabel", { label: entry.label })
										: t(h, "frame.hideLabel", { label: entry.label }),
									...sx(frameStyles.legendItem, entry.hidden && frameStyles.legendOff),
								})
								.on("click", toggle(entry.id))
								.children(...content),
				)
		}),
	)

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

export interface TipRow {
	readonly id: string
	readonly label: string
	readonly value: string
	readonly color: ChartColor | undefined
	readonly index: number
	readonly shape: "box" | "line" | "dashed"
}

/**
 * The values at one point, next to it: the value leads and the series name follows, each keyed by a
 * short stroke of its color. It sits beside the point, on whichever side has room.
 */
export const Tooltip = <M>(
	h: Html.H<M>,
	options: {
		readonly x: number
		readonly y: number
		readonly width: number
		readonly title: string
		readonly rows: ReadonlyArray<TipRow>
		readonly total?: string | undefined
	},
) =>
	h.div
		.attrs({ "aria-hidden": "true", ...sx(frameStyles.tipLayer) })
		.children(
			h.div
				.attrs(
					sx(
						frameStyles.tip,
						options.x > options.width / 2 ? frameStyles.tipBefore : frameStyles.tipAfter,
						placeStyles.at(px(options.x), px(options.y)),
					),
				)
				.children(
					h.p.attrs(sx(frameStyles.tipTitle)).children(options.title),
					h.div
						.attrs(sx(frameStyles.tipRows))
						.children(
							...options.rows.flatMap((row) => [
								h.span
									.key(`${row.id}-key`)
									.attrs(
										sx(
											slotOf(row.color, row.index),
											frameStyles.key,
											row.shape === "dashed" && frameStyles.keyDashed,
										),
									),
								h.span.key(`${row.id}-value`).attrs(sx(frameStyles.tipValue)).children(row.value),
								h.span.key(`${row.id}-name`).attrs(sx(frameStyles.tipName)).children(row.label),
							]),
							...(options.total === undefined
								? []
								: [
										h.span
											.key("total-key")
											.attrs(sx(frameStyles.key, frameStyles.keyEmpty, frameStyles.tipTotal)),
										h.span
											.key("total-value")
											.attrs(sx(frameStyles.tipValue, frameStyles.tipTotal))
											.children(options.total),
										h.span
											.key("total-name")
											.attrs(sx(frameStyles.tipName, frameStyles.tipTotal))
											.children(t(h, "frame.total")),
									]),
						),
				),
		)

// ---------------------------------------------------------------------------
// The table twin
// ---------------------------------------------------------------------------

export interface TableData {
	readonly caption: string
	/** the first column's header, then one per value column */
	readonly columns: ReadonlyArray<string>
	readonly rows: ReadonlyArray<{
		readonly key: string
		readonly head: string
		readonly cells: ReadonlyArray<string>
	}>
}

/**
 * The chart's data as a table. Hidden, it's what a screen reader browses; shown ("View as table"),
 * it replaces the plot for anyone who'd rather read numbers.
 */
export const DataTable = <M>(h: Html.H<M>, data: TableData, visible: boolean) => {
	const table = h.table.attrs(sx(frameStyles.table)).children(
		h.caption.attrs(sx(visible ? frameStyles.caption : visuallyHidden)).children(data.caption),
		h.thead.children(
			h.tr.children(
				...data.columns.map((column, i) =>
					h.th
						.key(String(i))
						.attrs({ scope: "col", ...sx(frameStyles.th, i === 0 && frameStyles.thFirst) })
						.children(column),
				),
			),
		),
		h.tbody.children(
			...data.rows.map((row) =>
				h.tr
					.key(row.key)
					.children(
						h.th
							.attrs({ scope: "row", ...sx(frameStyles.td, frameStyles.rowHead) })
							.children(row.head),
						...row.cells.map((cell, i) =>
							h.td.key(String(i)).attrs(sx(frameStyles.td)).children(cell),
						),
					),
			),
		),
	)
	return visible
		? h.div
				.attrs({
					tabindex: "0",
					role: "region",
					"aria-label": data.caption,
					...sx(frameStyles.tableWrap),
				})
				.children(table)
		: h.div.attrs(sx(visuallyHidden)).children(table)
}

/** Up to `limit` rows for a hidden table: a screen reader doesn't need 10,000, the visible table and the keyboard reach them all. */
export const tableLimit = 500

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

export interface StateOptions<M> {
	readonly status: ChartStatus
	readonly height: number
	readonly empty: boolean
	/** what nothing-to-show means here: "No deploys in this period." */
	readonly emptyText: string
	readonly error?: string | undefined
	readonly retry?: M | undefined
	/** every series is hidden: offer them back */
	readonly allHidden?: M | undefined
}

/** What a chart shows instead of its plot, in the plot's own height so nothing shifts. undefined: draw the plot. */
export const ChartState = <M>(h: Html.H<M>, options: StateOptions<M>) => {
	const box = placeStyles.box(px(options.height))
	if (options.status === "loading") {
		return h.div
			.attrs({
				role: "status",
				"aria-label": t(h, "frame.loadingChart"),
				...sx(frameStyles.plot, box),
			})
			.children(h.div.attrs(sx(frameStyles.skeleton)))
	}
	if (options.status === "error") {
		return h.div.attrs({ role: "alert", ...sx(frameStyles.state, box) }).children(
			h.p
				.attrs(sx(frameStyles.stateTitle, frameStyles.stateDanger))
				.children(t(h, "frame.couldnTLoadThis")),
			options.error !== undefined && h.p.attrs(sx(frameStyles.stateText)).children(options.error),
			options.retry !== undefined &&
				h.button
					.attrs({ type: "button", ...sx(frameStyles.stateButton) })
					.on("click", options.retry)
					.children(t(h, "frame.retry")),
		)
	}
	if (options.allHidden !== undefined) {
		return h.div.attrs({ role: "status", ...sx(frameStyles.state, box) }).children(
			h.p.attrs(sx(frameStyles.stateText)).children(t(h, "frame.everySeriesIsHidden")),
			h.button
				.attrs({ type: "button", ...sx(frameStyles.stateButton) })
				.on("click", options.allHidden)
				.children(t(h, "frame.showAll")),
		)
	}
	if (options.empty) {
		return h.div
			.attrs({ role: "status", ...sx(frameStyles.state, box) })
			.children(h.p.attrs(sx(frameStyles.stateText)).children(options.emptyText))
	}
	return undefined
}

/** The point being read, announced as the keyboard moves. Pointer moves stay quiet. */
export const Announce = <M>(h: Html.H<M>, text: string) =>
	h.div
		.attrs({ "aria-live": "polite", "aria-atomic": "true", ...sx(visuallyHidden) })
		.children(text)

/** The instructions a chart's focusable plot reads out. */
export const keyHelp = "Use the arrow keys to read each value, Home and End for the ends."
