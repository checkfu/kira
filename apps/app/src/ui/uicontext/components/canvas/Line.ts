import { boxFromPoints, elbowPoints, union } from "@kira/board/SketchGeometry"
import type { Box, Point } from "@kira/board/SketchGeometry"
import type { Shape } from "./Scene.ts"

// A line or an arrow that turns on its way: its two ends are `from` and `to`, and `points` are the
// ones between them, relative to the shape's x and y. The ends stay where they always were kept, so
// one drawn before lines could turn is one with nothing between, and an end tied to a shape moves
// alone. Where the line runs, how far along a place is and whether it goes all the way round are
// answered here once, for drawing it, for finding it under the pointer and for its box.

type End = NonNullable<Shape["from"]>

/** A cubic piece of a curve: where it starts, its two handles, and where it ends. */
type Piece = readonly [Point, Point, Point, Point]

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y

/** A smooth curve through every point: one piece from each to the next. One that ends where it starts is smooth there too. */
export const smoothPieces = (points: ReadonlyArray<Point>): ReadonlyArray<Piece> => {
	const last = points.length - 1
	const first = points[0]
	const final = points[last]
	const round = last > 1 && first !== undefined && final !== undefined && same(first, final)
	const at = (i: number) => points[round ? (i + last) % last : Math.max(0, Math.min(last, i))]
	return points.slice(1).map((end, i) => {
		const start = points[i] ?? end,
			before = at(i - 1) ?? start,
			after = at(i + 2) ?? end
		return [
			start,
			{ x: start.x + (end.x - before.x) / 6, y: start.y + (end.y - before.y) / 6 },
			{ x: end.x - (after.x - start.x) / 6, y: end.y - (after.y - start.y) / 6 },
			end,
		] as const
	})
}

/** How many straight steps stand for one piece of a curve. */
const STEPS = 12

const along = ([a, c1, c2, b]: Piece, t: number): Point => {
	const u = 1 - t
	const mix = (p: number, q: number, r: number, s: number) =>
		u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s
	return { x: mix(a.x, c1.x, c2.x, b.x), y: mix(a.y, c1.y, c2.y, b.y) }
}

/** The places a line runs through from `a` to `b` by way of `via`: its corners, or a curve in small steps. */
export const lineThrough = (
	a: Point,
	via: ReadonlyArray<Point>,
	b: Point,
	route: Shape["route"],
): ReadonlyArray<Point> =>
	route === "elbow"
		? elbowPoints(a, via, b)
		: route === "curved"
			? [
					a,
					...smoothPieces([a, ...via, b]).flatMap((piece) =>
						Array.from({ length: STEPS }, (_, i) => along(piece, (i + 1) / STEPS)),
					),
				]
			: [a, ...via, b]

/** The place halfway along a line: where its words sit. */
export const halfway = (points: ReadonlyArray<Point>): Point => {
	const lengths = points.slice(1).map((p, i) => {
		const q = points[i] ?? p
		return Math.hypot(p.x - q.x, p.y - q.y)
	})
	let left = lengths.reduce((sum, each) => sum + each, 0) / 2
	for (const [i, length] of lengths.entries()) {
		const a = points[i],
			b = points[i + 1]
		if (a !== undefined && b !== undefined && length > 0 && left <= length) {
			return { x: a.x + ((b.x - a.x) * left) / length, y: a.y + ((b.y - a.y) * left) / length }
		}
		left -= length
	}
	return points[0] ?? { x: 0, y: 0 }
}

/** The box around every point. */
export const boxAround = (points: ReadonlyArray<Point>): Box =>
	union(points.map((p) => boxFromPoints(p, p))) ?? { x: 0, y: 0, w: 0, h: 0 }

/** The fields of a line from `from` to `to` by way of `via`, given in world units: its ends, its box and the points between. */
export const placeLine = (from: End, to: End, via: ReadonlyArray<Point> = []) => {
	const b = boxAround([from, ...via, to])
	return { from, to, ...b, points: via.map((p) => [p.x - b.x, p.y - b.y] as const) }
}

/** Whether a line goes all the way round, back to where it started: it has an inside, which can be filled. */
export const isLoop = (s: Shape) =>
	s.kind === "line" &&
	s.from !== undefined &&
	s.to !== undefined &&
	s.from.shape === undefined &&
	s.to.shape === undefined &&
	same(s.from, s.to) &&
	(s.points ?? []).length >= 2

/** Whether a point is inside the ring of places a line runs through. */
export const insideRing = (p: Point, ring: ReadonlyArray<Point>) =>
	ring.reduce((inside, a, i) => {
		const b = ring[(i + 1) % ring.length] ?? a
		return a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
			? !inside
			: inside
	}, false)

/** `p` moved onto the nearest of the directions 15 degrees apart from `from`, as far from it as it was. */
export const steppedAngle = (from: Point, p: Point): Point => {
	const step = Math.PI / 12
	const angle = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step
	const far = Math.hypot(p.x - from.x, p.y - from.y)
	return {
		x: Math.round(from.x + Math.cos(angle) * far),
		y: Math.round(from.y + Math.sin(angle) * far),
	}
}
