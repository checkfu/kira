import { incoming, smooth } from "./Pen.ts"
import type { PenPoint } from "./Pen.ts"
import { onStage } from "./Turn.ts"
import type { Lie } from "./Turn.ts"

// The handles of a path's points: shown for the point last pressed, pulled to bend the path on
// either side of it. A point's handles mirror each
// other until alt parts them; from then on each keeps to itself.

export interface Place {
	readonly x: number
	readonly y: number
}
export interface Box extends Place {
	readonly width: number
	readonly height: number
}

/** Which of a point's two handles: the one the path comes in by, or the one it goes out by. */
export type Side = "in" | "out"

/** The handle's end, from its point. */
export const reachOf = (point: PenPoint, side: Side): Place =>
	side === "in" ? incoming(point) : { x: point.hx, y: point.hy }

/** The nearest of the eight ways an eighth of a turn apart, as far along it as `by` goes. */
export const squared = (by: Place): Place => {
	const way = (Math.round(Math.atan2(by.y, by.x) / (Math.PI / 4)) * Math.PI) / 4
	const [cos, sin] = [Math.cos(way), Math.sin(way)]
	const far = by.x * cos + by.y * sin
	return { x: far * cos, y: far * sin }
}

/**
 * The point with one of its handles pulled to `to`, from the point. The other mirrors it, unless
 * they are parted already or `parts` parts them: then it stays.
 */
export const pulled = (point: PenPoint, side: Side, to: Place, parts: boolean): PenPoint => {
	const { x, y } = point
	const alone = parts || point.ix !== undefined
	if (side === "in") {
		return alone
			? { x, y, hx: point.hx, hy: point.hy, ix: to.x, iy: to.y }
			: { x, y, hx: -to.x, hy: -to.y }
	}
	const stays = incoming(point)
	return { x, y, hx: to.x, hy: to.y, ...(alone ? { ix: stays.x, iy: stays.y } : {}) }
}

/** The points beside one, along the path; undefined past an end. */
const besides = (points: ReadonlyArray<PenPoint>, closed: boolean, index: number) => ({
	before: points[index - 1] ?? (closed ? points.at(-1) : undefined),
	after: points[index + 1] ?? (closed ? points[0] : undefined),
})

/** How much of the way to the next point a handle reaches when a corner is made smooth. */
const SMOOTHS = 1 / 3

/**
 * A corner made smooth, or a smooth point made a corner: a corner has no handles, and a smooth
 * point leans the way from the point before it to the one after.
 */
export const turnedPoint = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	index: number,
): PenPoint | undefined => {
	const point = points[index]
	if (point === undefined) {
		return undefined
	}
	const { x, y } = point
	if (smooth(point)) {
		return { x, y, hx: 0, hy: 0 }
	}
	const { before, after } = besides(points, closed, index)
	const from = before ?? point
	const to = after ?? point
	const spans = before === undefined || after === undefined ? 1 : 2
	const lean = (one: number, other: number) =>
		Math.round((((other - one) * SMOOTHS) / spans) * 100) / 100 || 0
	return { x, y, hx: lean(from.x, to.x), hy: lean(from.y, to.y) }
}

/** The handles of a point that bend the path: those reaching somewhere, with a path on their side. */
export const handlesAt = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	index: number | null,
): ReadonlyArray<{ readonly side: Side } & Place> => {
	const point = index === null ? undefined : points[index]
	if (point === undefined || index === null) {
		return []
	}
	const { before, after } = besides(points, closed, index)
	return [
		...(before === undefined ? [] : ["in" as const]),
		...(after === undefined ? [] : ["out" as const]),
	].flatMap((side) => {
		const to = reachOf(point, side)
		return to.x === 0 && to.y === 0 ? [] : [{ side, x: point.x + to.x, y: point.y + to.y }]
	})
}

/** Where a drawing lies: the box that holds it, and how it lies in that, in the same pixels. */
export interface Lies {
	readonly box: Box
	readonly lie: Lie
}

/** A drawing's points where they are drawn, in the pixels of `at`. */
export const placedPoints = (
	points: ReadonlyArray<PenPoint>,
	drawn: Box,
	{ box, lie }: Lies,
): ReadonlyArray<PenPoint> => {
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
	const across = lie.width / drawn.width
	const down = lie.height / drawn.height
	const reach = ({ x, y }: Place) => onStage(lie, { x: 0, y: 0 }, x * across, y * down)
	return points.map((point) => {
		const at = onStage(
			lie,
			middle,
			(point.x - drawn.x - drawn.width / 2) * across,
			(point.y - drawn.y - drawn.height / 2) * down,
		)
		const out = reach({ x: point.hx, y: point.hy })
		const into = reach(incoming(point))
		return {
			...at,
			hx: out.x,
			hy: out.y,
			...(point.ix === undefined ? {} : { ix: into.x, iy: into.y }),
		}
	})
}
