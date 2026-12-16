import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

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

/** How thick a ruler is, in screen pixels. */
export const RULER = 20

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
export const Rulers = <M>(
	h: Html.H<M>,
	options: {
		readonly camera: Camera
		readonly view: { readonly width: number; readonly height: number } | null
	},
) => {
	const { camera, view } = options
	if (view === null) {
		return false
	}
	const across = rulerTicks(camera.x, view.width, camera.zoom)
	const down = rulerTicks(camera.y, view.height, camera.zoom)
	return h.div
		.key("rulers")
		.attrs({ "aria-hidden": "true", "data-rulers": "", ...sx(styles.over) })
		.children(
			h.div
				.key("across")
				.attrs(sx(styles.top))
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
				.attrs(sx(styles.left))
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
		)
}
