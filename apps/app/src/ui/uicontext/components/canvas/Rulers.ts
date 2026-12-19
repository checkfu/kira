import { Schema } from "effect"
import type { Camera } from "./Camera.ts"

// Rulers and guides, host-free: the numbers a ruler marks at a zoom, where a guide is on screen,
// which guide a press lands on, and what dropping one does. A guide is a line across the page that
// moving and resizing snap to; it's kept with the page, not drawn in the design.

/** A line across the page at one world coordinate: "x" is vertical (dragged from the left ruler), "y" horizontal. */
export const RulerGuide = /* @__PURE__ */ Schema.Struct({
	axis: Schema.Literals(["x", "y"]),
	at: Schema.Number,
})
export type RulerGuide = typeof RulerGuide.Type

/** A ruler's thickness on screen. */
export const RULER = 20

/** The least space on screen between two labelled marks. */
const LABEL_GAP = 72

/** How far apart a ruler's numbered ticks and its small ones are. */
interface RulerStep {
	readonly major: number
	readonly minor: number
}

/**
 * The world distance between labelled marks at `zoom`: the smallest 1, 2 or 5 times a power of ten
 * that keeps them `LABEL_GAP` pixels apart, and the small marks between them.
 */
export const rulerStep = (zoom: number): RulerStep => {
	const want = LABEL_GAP / Math.max(zoom, 1e-6)
	const power = 10 ** Math.floor(Math.log10(want))
	const lead = [1, 2, 5, 10].find((n) => n * power >= want) ?? 10
	const major = lead * power
	return { major, minor: major / (lead === 2 ? 4 : 5) }
}

/** Each multiple of `step` from one world coordinate to another. */
export const rulerMarks = (from: number, to: number, step: number): ReadonlyArray<number> => {
	const marks: Array<number> = []
	for (let n = Math.ceil(from / step); n * step <= to; n++) {
		marks.push(Math.round(n * step * 1e6) / 1e6 + 0)
	}
	return marks
}

/** "1,200", "-40", "0.5": how a ruler writes a mark. */
export const markLabel = (value: number) =>
	new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(
		Object.is(value, -0) ? 0 : value,
	)

/** The world coordinate under a screen coordinate on one axis, to a whole pixel. */
export const worldAt = (camera: Camera, axis: "x" | "y", screen: number) =>
	Math.round(camera[axis] + screen / camera.zoom)

/** Where a guide is on screen. */
export const guideOnScreen = (camera: Camera, guide: RulerGuide) =>
	(guide.at - camera[guide.axis]) * camera.zoom

/** Which ruler a screen point is on: "y" for the top one (it makes horizontal guides), "x" for the left. */
export const rulerAt = (point: { readonly x: number; readonly y: number }): "x" | "y" | null =>
	point.y < RULER && point.x >= RULER ? "y" : point.x < RULER && point.y >= RULER ? "x" : null

/** The guide within `reach` screen pixels of a point, nearest first; its index, or -1. */
export const guideAt = (
	camera: Camera,
	guides: ReadonlyArray<RulerGuide>,
	point: { readonly x: number; readonly y: number },
	reach = 4,
): number => {
	let best = -1,
		distance = reach
	guides.forEach((g, i) => {
		const d = Math.abs(guideOnScreen(camera, g) - point[g.axis])
		if (d <= distance) {
			best = i
			distance = d
		}
	})
	return best
}

/** The guides after a drag: the guide at `at` (new when `index` is -1), or gone when dropped on its ruler. */
export const dropGuide = (
	guides: ReadonlyArray<RulerGuide>,
	drag: { readonly axis: "x" | "y"; readonly index: number; readonly at: number },
	deleted: boolean,
): ReadonlyArray<RulerGuide> => {
	if (deleted) {
		return guides.filter((_, i) => i !== drag.index)
	}
	const guide: RulerGuide = { axis: drag.axis, at: drag.at }
	return drag.index < 0 || drag.index >= guides.length
		? [...guides, guide]
		: guides.map((g, i) => (i === drag.index ? guide : g))
}

/** Whether a dragged guide is back over the ruler it came from, which deletes it. */
export const overRuler = (axis: "x" | "y", point: { readonly x: number; readonly y: number }) =>
	axis === "y" ? point.y < RULER : point.x < RULER
