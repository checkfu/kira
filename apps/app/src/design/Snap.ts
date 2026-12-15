// Snapping a carried layer: its left, center or right meets an x worth meeting (its frame's
// edges and center, the edges and centers of the layers beside it) when it comes within reach,
// and the same for its top, middle or bottom. A layer resized snaps the same way, by the edges
// its handle moves. What it snapped to is drawn as a guide.

interface Box {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** A guide: a line across the frame, where the carried layer met something. */
export interface Guide {
	readonly x1: number
	readonly y1: number
	readonly x2: number
	readonly y2: number
}

/** How much more a carried box moves to snap, and the guides drawn where it met something. */
export interface Snapped {
	readonly dx: number
	readonly dy: number
	readonly guides: ReadonlyArray<Guide>
}

/** How near, in the stage's pixels, a layer comes before it snaps. */
export const SNAP_REACH = 5

/** The xs and ys a box offers to meet: its edges and its center. */
export const linesOf = (box: Box) => ({
	xs: [box.x, box.x + box.width / 2, box.x + box.width],
	ys: [box.y, box.y + box.height / 2, box.y + box.height],
})

/** The nearest of `targets` to any of `own`, within reach: how far to move, and where it meets. */
const nearest = (own: ReadonlyArray<number>, targets: ReadonlyArray<number>, reach: number) => {
	let best: { readonly by: number; readonly at: number } | undefined
	for (const mine of own) {
		for (const target of targets) {
			const by = target - mine
			if (Math.abs(by) <= reach && (best === undefined || Math.abs(by) < Math.abs(best.by))) {
				best = { by, at: target }
			}
		}
	}
	return best
}

/**
 * Where a box carried to `moving` snaps: how much more to move it on each axis, and the guides
 * to draw across `frame` where it met something. Nothing within reach moves it nowhere.
 */
export const snapped = (
	moving: Box,
	targets: { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> },
	frame: Box,
	reach = SNAP_REACH,
): Snapped => {
	const own = linesOf(moving)
	const x = nearest(own.xs, targets.xs, reach)
	const y = nearest(own.ys, targets.ys, reach)
	const guides = [
		...(x === undefined ? [] : [{ x1: x.at, y1: frame.y, x2: x.at, y2: frame.y + frame.height }]),
		...(y === undefined ? [] : [{ x1: frame.x, y1: y.at, x2: frame.x + frame.width, y2: y.at }]),
	]
	return { dx: x?.by ?? 0, dy: y?.by ?? 0, guides }
}

/**
 * Where a box being resized snaps: only the edges its handle moves, each meeting an x or y worth
 * meeting when it comes within reach. `moves` says which way the handle pulls each axis: back to
 * its start, on to its end, or not at all. How much more the handle moves on each axis, and the
 * guides to draw across `frame`.
 */
export const edgesSnapped = (
	sizing: Box,
	moves: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 },
	targets: { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> },
	frame: Box,
	reach = SNAP_REACH,
): Snapped => {
	const edge = (way: -1 | 0 | 1, start: number, size: number) =>
		way === 0 ? [] : [way === -1 ? start : start + size]
	const x = nearest(edge(moves.x, sizing.x, sizing.width), targets.xs, reach)
	const y = nearest(edge(moves.y, sizing.y, sizing.height), targets.ys, reach)
	const guides = [
		...(x === undefined ? [] : [{ x1: x.at, y1: frame.y, x2: x.at, y2: frame.y + frame.height }]),
		...(y === undefined ? [] : [{ x1: frame.x, y1: y.at, x2: frame.x + frame.width, y2: y.at }]),
	]
	return { dx: x?.by ?? 0, dy: y?.by ?? 0, guides }
}
