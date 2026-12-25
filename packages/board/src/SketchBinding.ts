import { Schema } from "effect"
import { box, center, edgePoint, rotatePoint } from "./SketchGeometry.ts"
import type { Point } from "./SketchGeometry.ts"

// How the end of a line or an arrow is put on a shape. There are three ways, by where it is let go:
//
//   near the shape's line   it keeps that place on the line, a small gap off it ("orbit")
//   in the middle           it has no place of its own: it slides round to face the other end
//   elsewhere inside        it keeps that place inside the shape ("inside"); Alt does so anywhere
//
// A place is kept as a share of the shape's width and height, before the shape is turned, so it goes
// with the shape as it moves, is sized and turns. An end put on a shape before there were places has
// none, and slides as it did.

/** An end's hold on a shape: which one, and the place on it when it has one. */
export const Hold = /* @__PURE__ */ Schema.Struct({
	shape: Schema.String,
	/** the place, across and down, each from 0 to 1 */
	fixed: Schema.optional(Schema.Tuple([Schema.Finite, Schema.Finite])),
	/** whether the place is on the shape's line or inside it */
	mode: Schema.optional(Schema.Literals(["orbit", "inside"])),
})
export type Hold = typeof Hold.Type

/** An end of a line or an arrow: where it was put, and the shape it is on, if one, with its place there. */
export const ConnectorEnd = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	...Hold.fields,
	shape: Schema.optional(Schema.String),
})
export type ConnectorEnd = typeof ConnectorEnd.Type

/** Whether a shape is a line or an arrow: placed by its ends, which may be on other shapes, and never turned. */
export const isConnector = (shape: { readonly kind: string }) =>
	shape.kind === "line" || shape.kind === "arrow"

/** As much of a shape as an end is put on it by: its kind, and its box as it is turned. */
export interface Body {
	readonly kind: string
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
	readonly rotation?: number | undefined
}

/** How far off a shape's line an end stops: clear of the line it draws. */
export const gapFor = (strokeWidth: number | undefined) => 5 + (strokeWidth ?? 2) / 2

/** How near a shape's line an end is put on it, in the board's units: a little more when zoomed out. */
export const bindDistance = (zoom: number) => Math.max(15, Math.min(30, 15 / (zoom * 1.5)))

/** How near a side's middle an end goes to it, in screen pixels. */
const DOT_PX = 8

const turnedBy = (s: Body, p: Point, by: number) =>
	(s.rotation ?? 0) === 0
		? p
		: rotatePoint(p, center(box(s.x, s.y, s.w, s.h)), by * (s.rotation ?? 0))
/** A point of the board as the shape would have it unturned, and back. */
const inShape = (s: Body, p: Point) => turnedBy(s, p, -1)
const onBoard = (s: Body, p: Point) => turnedBy(s, p, 1)

const shareAlong = (v: number, size: number) =>
	Math.round(Math.max(0, Math.min(1, size === 0 ? 0.5 : v / size)) * 10_000) / 10_000

const share = (s: Body, p: Point): readonly [number, number] => {
	return [shareAlong(p.x - s.x, s.w), shareAlong(p.y - s.y, s.h)]
}
const at = (s: Body, [fx, fy]: readonly [number, number]): Point => ({
	x: s.x + s.w * fx,
	y: s.y + s.h * fy,
})

const nearestOn = (p: Point, a: Point, b: Point): Point => {
	const dx = b.x - a.x,
		dy = b.y - a.y
	const len = dx * dx + dy * dy
	const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
	return { x: a.x + dx * t, y: a.y + dy * t }
}

/** A straight-sided shape's sides, clockwise from the top. */
const sidesOf = (s: Body): ReadonlyArray<readonly [Point, Point]> => {
	const corners =
		s.kind === "diamond"
			? [at(s, [0.5, 0]), at(s, [1, 0.5]), at(s, [0.5, 1]), at(s, [0, 0.5])]
			: [at(s, [0, 0]), at(s, [1, 0]), at(s, [1, 1]), at(s, [0, 1])]
	return corners.map((corner, i) => [corner, corners[(i + 1) % 4] ?? corner] as const)
}

const unit = (v: Point) => {
	const len = Math.hypot(v.x, v.y) || 1
	return { x: v.x / len, y: v.y / len }
}

/** Where a point is nearest on a shape's outline, and the way out of the shape there. */
interface OnLine {
	readonly place: Point
	readonly out: Point
}

/** The place on an unturned shape's line nearest a point, and the way out from it. */
const onLine = (s: Body, p: Point): OnLine => {
	const c = center(box(s.x, s.y, s.w, s.h))
	if (s.kind === "ellipse") {
		const rx = Math.max(1, s.w / 2),
			ry = Math.max(1, s.h / 2)
		const dx = p.x - c.x,
			dy = p.y - c.y
		const far = Math.hypot(dx / rx, dy / ry)
		const q = far === 0 ? { x: 0, y: -ry } : { x: dx / far, y: dy / far }
		return {
			place: { x: c.x + q.x, y: c.y + q.y },
			out: unit({ x: q.x / (rx * rx), y: q.y / (ry * ry) }),
		}
	}
	const found = sidesOf(s)
		.map(([a, b]) => ({ a, b, place: nearestOn(p, a, b) }))
		.reduce((best, each) =>
			Math.hypot(p.x - each.place.x, p.y - each.place.y) <
			Math.hypot(p.x - best.place.x, p.y - best.place.y)
				? each
				: best,
		)
	// the sides run clockwise, so the way out is to their left
	return { place: found.place, out: unit({ x: found.b.y - found.a.y, y: found.a.x - found.b.x }) }
}

/** The middle of each of a shape's sides, where an end goes when it comes near. */
export const sideMiddles = (s: Body): ReadonlyArray<Point> =>
	(s.kind === "ellipse"
		? [at(s, [0.5, 0]), at(s, [1, 0.5]), at(s, [0.5, 1]), at(s, [0, 0.5])]
		: sidesOf(s).map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }))
	).map((p) => onBoard(s, p))

/** The hold an end already has. */
export const holdOf = (end: ConnectorEnd | undefined): Hold | null =>
	end?.shape === undefined
		? null
		: {
				shape: end.shape,
				...(end.fixed !== undefined && { fixed: end.fixed }),
				...(end.mode !== undefined && { mode: end.mode }),
			}

/** The hold an end let go at `p` has on a shape. `inside`: Alt is held, which keeps the place as it is. */
export const holdAt = (
	s: Body & { readonly id: string },
	p: Point,
	options: { readonly zoom: number; readonly inside: boolean },
): Hold => {
	const q = inShape(s, p)
	if (options.inside) {
		return { shape: s.id, fixed: share(s, q), mode: "inside" }
	}
	const dot = sideMiddles(s).find(
		(each) => Math.hypot(p.x - each.x, p.y - each.y) * options.zoom <= DOT_PX,
	)
	if (dot !== undefined) {
		return { shape: s.id, fixed: share(s, inShape(s, dot)), mode: "orbit" }
	}
	const [fx, fy] = share(s, q)
	if (Math.abs(fx - 0.5) < 0.25 && Math.abs(fy - 0.5) < 0.25) {
		return { shape: s.id }
	}
	const { place, out } = onLine(s, q)
	const outside = (q.x - place.x) * out.x + (q.y - place.y) * out.y >= 0
	return outside || Math.hypot(q.x - place.x, q.y - place.y) <= bindDistance(options.zoom)
		? { shape: s.id, fixed: share(s, place), mode: "orbit" }
		: { shape: s.id, fixed: [fx, fy], mode: "inside" }
}

/** Where an end with a place on a shape is. */
export const placeOf = (
	s: Body,
	fixed: readonly [number, number],
	mode: Hold["mode"],
	gap: number,
): Point => {
	if (mode === "inside") {
		return onBoard(s, at(s, fixed))
	}
	const { place, out } = onLine(s, at(s, fixed))
	return onBoard(s, { x: place.x + out.x * gap, y: place.y + out.y * gap })
}

/** The way straight out of a shape from a place on its line. */
export const wayOut = (s: Body, fixed: readonly [number, number]): Point => {
	const { out } = onLine(s, at(s, fixed))
	return (s.rotation ?? 0) === 0 ? out : rotatePoint(out, { x: 0, y: 0 }, s.rotation ?? 0)
}

/** Where an end with no place of its own meets a shape, on the way from its middle toward `toward`. */
export const facing = (s: Body, toward: Point, gap: number): Point => {
	const b = box(s.x, s.y, s.w, s.h)
	const q = inShape(s, toward)
	if (s.kind !== "ellipse" && s.kind !== "diamond") {
		return onBoard(s, edgePoint(b, q, gap))
	}
	const c = center(b)
	const dx = q.x - c.x,
		dy = q.y - c.y
	const len = Math.hypot(dx, dy)
	if (len === 0) {
		return c
	}
	const rx = Math.max(1, b.w / 2),
		ry = Math.max(1, b.h / 2)
	const t =
		s.kind === "ellipse"
			? 1 / Math.hypot(dx / rx, dy / ry)
			: 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry)
	return onBoard(s, { x: c.x + dx * t + (dx / len) * gap, y: c.y + dy * t + (dy / len) * gap })
}
