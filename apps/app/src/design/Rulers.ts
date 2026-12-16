import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { RULER_GUIDES_MOST } from "@kira/board/RulerGuides"
import type { RulerGuides } from "@kira/board/RulerGuides"
import { dragGuide } from "./GuideDrag.ts"
import type { GuideDragged } from "./GuideDrag.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

/** How thick a ruler is, in screen pixels. */
const RULER = 20

// The rulers along the stage's top and left edges: ticks at round numbers of the canvas's own
// pixels, labelled, following the camera's pan and zoom.

/** How far apart, in screen pixels, labels are kept at least. */
const LABEL_APART = 80

/** One tick: where it is on the canvas and on the screen, whether it is a labelled one. */
export interface Tick {
	readonly at: number
	readonly px: number
	readonly major: boolean
	readonly label: string | null
}

/** The round steps: 1, 2 and 5 of every power of ten. */
const ROUND = [1, 2, 5]

/** The smallest round step of the canvas whose labels are at least `LABEL_APART` pixels apart at this zoom. */
export const majorStep = (zoom: number): number => {
	for (let power = -3; power < 12; power++) {
		for (const base of ROUND) {
			const step = base * 10 ** power
			if (step * zoom >= LABEL_APART) {
				return step
			}
		}
	}
	return 10 ** 12
}

/** A number of the canvas as it is labelled: no float noise, no trailing zeros. */
const labelOf = (value: number): string => String(Math.round(value * 1000) / 1000)

/**
 * The ticks along one ruler: `length` screen pixels, showing the canvas from `start` at `zoom`.
 * A labelled tick at each round step, and nine more between each pair.
 */
export const rulerTicks = (start: number, length: number, zoom: number): ReadonlyArray<Tick> => {
	if (!(zoom > 0) || !(length > 0)) {
		return []
	}
	const major = majorStep(zoom)
	const minor = major / 10
	const end = start + length / zoom
	const first = Math.ceil(start / minor - 1e-9)
	const last = Math.floor(end / minor + 1e-9)
	const ticks: Array<Tick> = []
	for (let index = first; index <= last; index++) {
		const at = Math.round(index * minor * 1e6) / 1e6
		const isMajor = ((index % 10) + 10) % 10 === 0
		ticks.push({
			at,
			px: (at - start) * zoom + 0,
			major: isMajor,
			label: isMajor ? labelOf(at) : null,
		})
	}
	return ticks
}

// ---- Drawn ---------------------------------------------------------------------------------------

const styles = stylex.create({
	over: { position: "absolute", inset: 0, pointerEvents: "none", zIndex: 3 },
	top: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		height: RULER,
		backgroundColor: color.panel,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		overflow: "hidden",
	},
	left: {
		position: "absolute",
		top: 0,
		left: 0,
		bottom: 0,
		width: RULER,
		backgroundColor: color.panel,
		borderRightWidth: 1,
		borderRightStyle: "solid",
		borderRightColor: color.line,
		overflow: "hidden",
	},
	svg: { display: "block", width: "100%", height: "100%", overflow: "hidden" },
	ticks: { stroke: color.faint, strokeWidth: 1, fill: "none" },
	label: { fill: color.muted, fontSize: 10, fontWeight: 500, stroke: "none" },
	pull: { pointerEvents: "auto", cursor: "default", touchAction: "none" },
	// a guide: a thin line, with a wider strip around it to take hold of
	guideAcross: {
		position: "absolute",
		top: RULER,
		bottom: 0,
		width: 9,
		marginLeft: -4,
		cursor: "col-resize",
		pointerEvents: "auto",
		touchAction: "none",
	},
	guideDown: {
		position: "absolute",
		left: RULER,
		right: 0,
		height: 9,
		marginTop: -4,
		cursor: "row-resize",
		pointerEvents: "auto",
		touchAction: "none",
	},
	still: { pointerEvents: "none" },
	gone: { opacity: 0 },
	lineAcross: {
		position: "absolute",
		top: 0,
		bottom: 0,
		left: 4,
		width: 1,
		backgroundColor: "#06b6d4",
		pointerEvents: "none",
	},
	lineDown: {
		position: "absolute",
		left: 0,
		right: 0,
		top: 4,
		height: 1,
		backgroundColor: "#06b6d4",
		pointerEvents: "none",
	},
})

/** The strokes of one ruler: a short line for each tick, a long one for each labelled. */
const strokes = (ticks: ReadonlyArray<Tick>, across: boolean) =>
	ticks
		.map((tick) => {
			const at = Math.round(tick.px) + 0.5
			const to = tick.major ? 0 : RULER - 6
			return across ? `M${at} ${RULER}V${to}` : `M${RULER} ${at}H${to}`
		})
		.join("")

/**
 * The rulers over the stage's top and left edges, for the part of the canvas the camera shows. They
 * take no pointer: they are only read.
 */
/** A guide drawn: where it stands, and where it was when it began to be dragged. */
interface Drawn {
	readonly axis: "x" | "y"
	readonly was: number | null
	readonly at: number | null
}

/** The guides to draw: those the page holds, the one being dragged where it is dragged to. */
const drawnGuides = (guides: RulerGuides, guiding: Drawn | null): ReadonlyArray<Drawn> => [
	...(["x", "y"] as const).flatMap((axis) =>
		guides[axis].map((place): Drawn => {
			const moved = guiding !== null && guiding.axis === axis && guiding.was === place
			return { axis, was: place, at: moved ? guiding.at : place }
		}),
	),
	...(guiding !== null && guiding.was === null ? [guiding] : []),
]

/**
 * The rulers over the stage's top and left edges, for the part of the canvas the camera shows, and
 * the guides dragged out of them: a drag from a ruler makes one, a drag of one moves it, and let go
 * over a ruler it is taken away.
 */
export const Rulers = <M>(
	h: Html.H<M>,
	options: {
		readonly camera: Camera
		readonly view: { readonly width: number; readonly height: number } | null
		readonly guides: RulerGuides
		/** the guide being dragged now */
		readonly guiding: Drawn | null
		readonly to: (dragged: GuideDragged) => M
	},
) => {
	const { camera, view, guides, guiding } = options
	if (view === null) {
		return false
	}
	const across = rulerTicks(camera.x, view.width, camera.zoom)
	const down = rulerTicks(camera.y, view.height, camera.zoom)
	const guide = (each: Drawn) => {
		const across = each.axis === "x"
		const shown = each.at ?? each.was ?? 0
		const px = (across ? shown - camera.x : shown - camera.y) * camera.zoom
		const held = guiding !== null && guiding.axis === each.axis && guiding.was === each.was
		// out of sight, and not the one in hand: left out
		if (!held && (px < RULER || px > (across ? view.width : view.height))) {
			return []
		}
		const key = `${each.axis}${each.was ?? "new"}`
		const line = h.div.key("line").attrs(sx(across ? styles.lineAcross : styles.lineDown))
		const strip = h.div
			.key(key)
			.attrs({
				"data-guide": "",
				"data-axis": each.axis,
				"data-was": each.was === null ? "" : String(each.was),
				"data-at": String(shown),
				...sx(
					across ? styles.guideAcross : styles.guideDown,
					each.was === null && styles.still,
					each.at === null && styles.gone,
				),
			})
			.style(across ? { left: `${px}px` } : { top: `${px}px` })
		return [
			each.was === null
				? strip.children(line)
				: strip.onMount(dragGuide(options.to)).children(line),
		]
	}
	return h.div
		.key("rulers")
		.attrs({ "data-rulers": String(RULER), ...sx(styles.over) })
		.children(
			h.div
				.key("across")
				.attrs({
					"aria-hidden": "true",
					"data-ruler": "top",
					"data-axis": "y",
					...sx(styles.top, styles.pull),
				})
				.onMount(dragGuide(options.to))
				.children(
					h.svg.attrs(sx(styles.svg)).children(
						h.path.attrs({ d: strokes(across, true), ...sx(styles.ticks) }),
						across.flatMap((tick) =>
							tick.label === null
								? []
								: [
										h.svgText
											.key(`x${tick.at}`)
											.attrs({ x: String(Math.round(tick.px) + 3), y: "10", ...sx(styles.label) })
											.children(tick.label),
									],
						),
					),
				),
			h.div
				.key("down")
				.attrs({
					"aria-hidden": "true",
					"data-ruler": "left",
					"data-axis": "x",
					...sx(styles.left, styles.pull),
				})
				.onMount(dragGuide(options.to))
				.children(
					h.svg.attrs(sx(styles.svg)).children(
						h.path.attrs({ d: strokes(down, false), ...sx(styles.ticks) }),
						down.flatMap((tick) =>
							tick.label === null
								? []
								: [
										h.svgText
											.key(`y${tick.at}`)
											.attrs({
												transform: `rotate(-90 10 ${Math.round(tick.px) - 3})`,
												x: "10",
												y: String(Math.round(tick.px) - 3),
												...sx(styles.label),
											})
											.children(tick.label),
									],
						),
					),
				),
			...drawnGuides(guides, guiding).flatMap(guide),
		)
}

const added = (places: ReadonlyArray<number>, at: number | null) =>
	at === null || places.includes(at) || places.length >= RULER_GUIDES_MOST
		? places
		: [...places, at].toSorted((one, other) => one - other)

/**
 * The guides after a drag of one is let go: a new one (`was` none) where it was dropped, or one moved
 * there. Let go over a ruler (`at` none), a dragged one is taken away and a new one is never made.
 */
export const guidesAfter = (
	guides: RulerGuides,
	drag: { readonly axis: "x" | "y"; readonly was: number | null; readonly at: number | null },
): RulerGuides => {
	const along = guides[drag.axis].filter((place) => place !== drag.was)
	const next = added(along, drag.at)
	return drag.axis === "x" ? { x: next, y: guides.y } : { x: guides.x, y: next }
}

/** Where the guides are on the stage, in its own pixels, as the camera shows the page. */
export const guidesOnScreen = (guides: RulerGuides, camera: Camera) => ({
	xs: guides.x.map((place) => (place - camera.x) * camera.zoom),
	ys: guides.y.map((place) => (place - camera.y) * camera.zoom),
})
