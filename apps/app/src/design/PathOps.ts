// Boolean operations on filled shapes: union, subtract, intersect and exclude. A shape is a set of
// closed rings filled by the nonzero rule, in one space. Curves are flattened into short lines
// first, so a result is made of lines only. Every edge of every shape is split where it crosses
// another; a piece is kept when the result is filled on one side of it and not on the other, turned
// so the filled side is on its left, and the kept pieces are joined end to end into rings.

/** What two or more shapes combine into. */
export const OPERATIONS = ["union", "subtract", "intersect", "exclude"] as const
export type Operation = (typeof OPERATIONS)[number]

export interface Point {
	readonly x: number
	readonly y: number
}
/** A closed run of points: the last joins the first. */
export type Ring = ReadonlyArray<Point>
/** A filled shape: rings filled by the nonzero rule. */
export type Shape = ReadonlyArray<Ring>

// ---- Flattening -------------------------------------------------------------------------------

/** How many lines a curve becomes: enough that a curve of a few hundred pixels reads as smooth. */
const CURVE_STEPS = 24
/** How many lines a quarter of a rounded corner becomes. */
const CORNER_STEPS = 12

const cubic = (p0: Point, p1: Point, p2: Point, p3: Point): ReadonlyArray<Point> =>
	Array.from({ length: CURVE_STEPS }, (_, at) => {
		const t = (at + 1) / CURVE_STEPS
		const u = 1 - t
		return {
			x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
			y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
		}
	})

const NUMBER = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`
const STEP = new RegExp(String.raw`([MLHVCSQTZmlhvcsqtz])((?:\s*,?\s*${NUMBER})*)`, "gu")
const NUMBERS = new RegExp(NUMBER, "gu")
/** How many numbers each step takes, once. */
const TAKES = new Map([
	["m", 2],
	["l", 2],
	["h", 1],
	["v", 1],
	["c", 6],
	["s", 4],
	["q", 4],
	["t", 2],
	["z", 0],
])

/**
 * A path's d attribute as rings: moves, lines, cubic and quadratic curves, absolute or relative,
 * each subpath closed as a fill closes it. Undefined for one with arcs, or with anything else it
 * cannot read: what it would combine could not be trusted.
 */
export const ringsOfPath = (d: string): ReadonlyArray<Ring> | undefined => {
	const leftover = d.replaceAll(STEP, "").trim()
	if (leftover !== "") {
		return undefined
	}
	const rings: Array<Array<Point>> = []
	let ring: Array<Point> = []
	let at: Point = { x: 0, y: 0 }
	let start: Point = at
	// the last curve's second handle, for a smooth step to mirror
	let handle: Point | null = null
	let quadHandle: Point | null = null
	const end = () => {
		if (ring.length > 2) {
			rings.push(ring)
		}
		ring = []
	}
	for (const [, letter = "", body = ""] of d.matchAll(STEP)) {
		const lower = letter.toLowerCase()
		const relative = letter === lower
		const numbers = (body.match(NUMBERS) ?? []).map(Number)
		const takes = TAKES.get(lower) ?? 0
		if (takes === 0) {
			end()
			at = start
			handle = null
			quadHandle = null
			continue
		}
		if (numbers.length === 0 || numbers.length % takes !== 0) {
			return undefined
		}
		for (let from = 0; from < numbers.length; from += takes) {
			const n = numbers.slice(from, from + takes)
			const pt = (i: number): Point =>
				relative
					? { x: at.x + (n[i] ?? 0), y: at.y + (n[i + 1] ?? 0) }
					: { x: n[i] ?? 0, y: n[i + 1] ?? 0 }
			// after a move, further pairs are lines
			const step = lower === "m" && from > 0 ? "l" : lower
			let next: Point
			let nextHandle: Point | null = null
			let nextQuad: Point | null = null
			if (step === "m") {
				end()
				next = pt(0)
				start = next
				ring = [next]
			} else if (step === "l" || step === "t") {
				next = pt(0)
				if (step === "t") {
					const control: Point =
						quadHandle === null ? at : { x: 2 * at.x - quadHandle.x, y: 2 * at.y - quadHandle.y }
					nextQuad = control
					ring.push(
						...cubic(
							at,
							{ x: at.x + (2 / 3) * (control.x - at.x), y: at.y + (2 / 3) * (control.y - at.y) },
							{
								x: next.x + (2 / 3) * (control.x - next.x),
								y: next.y + (2 / 3) * (control.y - next.y),
							},
							next,
						),
					)
				} else {
					ring.push(next)
				}
			} else if (step === "h" || step === "v") {
				const value = n[0] ?? 0
				next =
					step === "h"
						? { x: relative ? at.x + value : value, y: at.y }
						: { x: at.x, y: relative ? at.y + value : value }
				ring.push(next)
			} else if (step === "c" || step === "s") {
				const first: Point =
					step === "c"
						? pt(0)
						: handle === null
							? at
							: { x: 2 * at.x - handle.x, y: 2 * at.y - handle.y }
				const second = step === "c" ? pt(2) : pt(0)
				next = step === "c" ? pt(4) : pt(2)
				nextHandle = second
				ring.push(...cubic(at, first, second, next))
			} else {
				const control = pt(0)
				next = pt(2)
				nextQuad = control
				ring.push(
					...cubic(
						at,
						{ x: at.x + (2 / 3) * (control.x - at.x), y: at.y + (2 / 3) * (control.y - at.y) },
						{
							x: next.x + (2 / 3) * (control.x - next.x),
							y: next.y + (2 / 3) * (control.y - next.y),
						},
						next,
					),
				)
			}
			at = next
			handle = nextHandle
			quadHandle = nextQuad
		}
	}
	end()
	return rings
}

/** The four corners' radii of a box, top left first and on round it, each across and down. */
export type Radii = readonly [Point, Point, Point, Point]

/**
 * A box's outline from its corner at the origin, with its corners rounded as CSS rounds them: the
 * radii shrunk all alike where two on one side would overlap.
 */
export const roundedBox = (width: number, height: number, radii: Radii): Ring => {
	const [tl, tr, br, bl] = radii
	const fit = Math.min(
		1,
		width / Math.max(tl.x + tr.x, 1e-9),
		width / Math.max(bl.x + br.x, 1e-9),
		height / Math.max(tl.y + bl.y, 1e-9),
		height / Math.max(tr.y + br.y, 1e-9),
	)
	const corner = (centre: Point, r: Point, from: number): ReadonlyArray<Point> =>
		r.x <= 0 || r.y <= 0
			? [centre]
			: Array.from({ length: CORNER_STEPS + 1 }, (_, at) => {
					const angle = from + ((at / CORNER_STEPS) * Math.PI) / 2
					return {
						x: centre.x + r.x * fit * Math.cos(angle),
						y: centre.y + r.y * fit * Math.sin(angle),
					}
				})
	const s = (r: Point): Point => ({ x: r.x * fit, y: r.y * fit })
	return [
		...corner({ x: s(tl).x, y: s(tl).y }, tl, Math.PI),
		...corner({ x: width - s(tr).x, y: s(tr).y }, tr, (3 * Math.PI) / 2),
		...corner({ x: width - s(br).x, y: height - s(br).y }, br, 0),
		...corner({ x: s(bl).x, y: height - s(bl).y }, bl, Math.PI / 2),
	]
}

// ---- Combining --------------------------------------------------------------------------------

/** How a ring winds round a point: nonzero is inside. */
const windingAt = (ring: Ring, p: Point) => {
	let winding = 0
	for (let i = 0; i < ring.length; i++) {
		const a = ring[i] ?? p
		const b = ring[(i + 1) % ring.length] ?? p
		const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)
		if (a.y <= p.y) {
			if (b.y > p.y && side > 0) {
				winding++
			}
		} else if (b.y <= p.y && side < 0) {
			winding--
		}
	}
	return winding
}

const insideOf = (shape: Shape, p: Point) =>
	shape.reduce((sum, ring) => sum + windingAt(ring, p), 0) !== 0

/** Whether the result of `operation` is filled where these shapes, in order, are or are not. */
const filled = (operation: Operation, inside: ReadonlyArray<boolean>): boolean => {
	switch (operation) {
		case "union":
			return inside.some(Boolean)
		case "intersect":
			return inside.every(Boolean)
		case "subtract":
			return inside[0] === true && !inside.slice(1).some(Boolean)
		case "exclude":
			return inside.filter(Boolean).length % 2 === 1
	}
}

interface Segment {
	readonly a: Point
	readonly b: Point
	/** where along it others cross it, from 0 to 1, with the point there */
	readonly cuts: Array<{ readonly t: number; readonly at: Point }>
}

/** Where two segments cross, along each; undefined where they do not, or lie along one line. */
const crossing = (one: Segment, other: Segment) => {
	const rx = one.b.x - one.a.x
	const ry = one.b.y - one.a.y
	const sx = other.b.x - other.a.x
	const sy = other.b.y - other.a.y
	const denominator = rx * sy - ry * sx
	if (Math.abs(denominator) < 1e-12) {
		return undefined
	}
	const qx = other.a.x - one.a.x
	const qy = other.a.y - one.a.y
	const t = (qx * sy - qy * sx) / denominator
	const u = (qx * ry - qy * rx) / denominator
	return t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9 ? undefined : { t, u }
}

/** Where a point lies along a segment, from 0 to 1, when it lies on it. */
const along = (segment: Segment, p: Point, tolerance: number) => {
	const dx = segment.b.x - segment.a.x
	const dy = segment.b.y - segment.a.y
	const length = dx * dx + dy * dy
	if (length === 0) {
		return undefined
	}
	const t = ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / length
	const off = Math.abs((p.x - segment.a.x) * dy - (p.y - segment.a.y) * dx) / Math.sqrt(length)
	return t > 0 && t < 1 && off <= tolerance ? t : undefined
}

/** A point rounded to the grid points are matched on, as text. */
const keyOf = (p: Point) => `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`

/** A ring with the points that lie on the line between their neighbours taken out. */
const simplified = (ring: Ring, tolerance: number): Ring => {
	let points = [...ring]
	let changed = true
	while (changed && points.length > 3) {
		changed = false
		for (let i = 0; i < points.length && points.length > 3; i++) {
			const prev = points[(i - 1 + points.length) % points.length] ?? { x: 0, y: 0 }
			const here = points[i] ?? prev
			const next = points[(i + 1) % points.length] ?? prev
			const dx = next.x - prev.x
			const dy = next.y - prev.y
			const length = Math.hypot(dx, dy)
			const off =
				length === 0
					? Math.hypot(here.x - prev.x, here.y - prev.y)
					: Math.abs((here.x - prev.x) * dy - (here.y - prev.y) * dx) / length
			if (off <= tolerance) {
				points = points.filter((_, at) => at !== i)
				changed = true
			}
		}
	}
	return points
}

const areaOf = (ring: Ring) =>
	ring.reduce((sum, p, i) => {
		const q = ring[(i + 1) % ring.length] ?? p
		return sum + p.x * q.y - q.x * p.y
	}, 0) / 2

/**
 * The rings of `operation` over the shapes, in order: subtract takes every later shape from the
 * first. Each ring has the filled side on its left, so holes wind the other way and the nonzero
 * rule fills the result.
 */
export const combined = (
	shapes: ReadonlyArray<Shape>,
	operation: Operation,
): ReadonlyArray<Ring> => {
	const all = shapes.flatMap((shape) => shape.flat())
	if (all.length === 0) {
		return []
	}
	const xs = all.map((p) => p.x)
	const ys = all.map((p) => p.y)
	const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1)
	const tolerance = size * 1e-9
	const segments: Array<Segment> = shapes.flatMap((shape) =>
		shape.flatMap((ring) =>
			ring.flatMap((a, i): ReadonlyArray<Segment> => {
				const b = ring[(i + 1) % ring.length] ?? a
				return a.x === b.x && a.y === b.y ? [] : [{ a, b, cuts: [] }]
			}),
		),
	)
	for (let i = 0; i < segments.length; i++) {
		const one = segments[i]
		if (one === undefined) {
			continue
		}
		for (let j = i + 1; j < segments.length; j++) {
			const other = segments[j]
			if (
				other === undefined ||
				Math.max(one.a.x, one.b.x) < Math.min(other.a.x, other.b.x) - tolerance ||
				Math.max(other.a.x, other.b.x) < Math.min(one.a.x, one.b.x) - tolerance ||
				Math.max(one.a.y, one.b.y) < Math.min(other.a.y, other.b.y) - tolerance ||
				Math.max(other.a.y, other.b.y) < Math.min(one.a.y, one.b.y) - tolerance
			) {
				continue
			}
			const cross = crossing(one, other)
			if (cross !== undefined) {
				// one point for both, so the pieces either side of it meet exactly
				const at = {
					x: one.a.x + cross.t * (one.b.x - one.a.x),
					y: one.a.y + cross.t * (one.b.y - one.a.y),
				}
				one.cuts.push({ t: cross.t, at })
				other.cuts.push({ t: cross.u, at })
				continue
			}
			// along one line: each is cut where the other's ends lie on it
			for (const [on, ends] of [
				[one, other],
				[other, one],
			] as const) {
				for (const end of [ends.a, ends.b]) {
					const t = along(on, end, tolerance * 10)
					if (t !== undefined) {
						on.cuts.push({ t, at: end })
					}
				}
			}
		}
	}
	const step = size * 1e-6
	const kept = new Map<string, { readonly from: Point; readonly to: Point }>()
	for (const segment of segments) {
		const points = [
			segment.a,
			...segment.cuts.toSorted((x, y) => x.t - y.t).map((cut) => cut.at),
			segment.b,
		]
		for (let i = 0; i + 1 < points.length; i++) {
			const a = points[i] ?? segment.a
			const b = points[i + 1] ?? segment.b
			const dx = b.x - a.x
			const dy = b.y - a.y
			const length = Math.hypot(dx, dy)
			if (keyOf(a) === keyOf(b) || length === 0) {
				continue
			}
			const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
			const normal = { x: (-dy / length) * step, y: (dx / length) * step }
			const left = filled(
				operation,
				shapes.map((shape) => insideOf(shape, { x: middle.x + normal.x, y: middle.y + normal.y })),
			)
			const right = filled(
				operation,
				shapes.map((shape) => insideOf(shape, { x: middle.x - normal.x, y: middle.y - normal.y })),
			)
			if (left === right) {
				continue
			}
			const edge = left ? { from: a, to: b } : { from: b, to: a }
			// a piece two shapes share is kept once
			kept.set(`${keyOf(edge.from)}>${keyOf(edge.to)}`, edge)
		}
	}
	const leaving = new Map<string, Array<{ readonly from: Point; readonly to: Point }>>()
	for (const edge of kept.values()) {
		const key = keyOf(edge.from)
		leaving.set(key, [...(leaving.get(key) ?? []), edge])
	}
	const rings: Array<Ring> = []
	for (const first of kept.values()) {
		const from = leaving.get(keyOf(first.from))
		if (from === undefined || !from.includes(first)) {
			continue
		}
		const ring: Array<Point> = []
		let edge: { readonly from: Point; readonly to: Point } | undefined = first
		// a ring is never longer than every kept piece
		for (let guard = 0; edge !== undefined && guard <= kept.size; guard++) {
			const out = leaving.get(keyOf(edge.from)) ?? []
			leaving.set(
				keyOf(edge.from),
				out.filter((each) => each !== edge),
			)
			ring.push(edge.from)
			if (keyOf(edge.to) === keyOf(first.from)) {
				break
			}
			edge = leaving.get(keyOf(edge.to))?.[0]
		}
		const clean = simplified(ring, size * 1e-7)
		if (clean.length > 2 && Math.abs(areaOf(clean)) > tolerance) {
			rings.push(clean)
		}
	}
	return rings
}

// ---- Writing ------------------------------------------------------------------------------------

/** A number for a path: two decimals at most, and no "-0". */
const n = (value: number) => String(Math.round(value * 100) / 100 || 0)

/** Rings as a path's d attribute, moved by `by`. */
export const pathOfRings = (rings: ReadonlyArray<Ring>, by: Point = { x: 0, y: 0 }): string =>
	rings
		.map((ring) => `M${ring.map((p) => `${n(p.x - by.x)} ${n(p.y - by.y)}`).join(" L")} Z`)
		.join(" ")

/** The box round every point of the rings. */
export const boundsOf = (rings: ReadonlyArray<Ring>) => {
	const points = rings.flat()
	const xs = points.map((p) => p.x)
	const ys = points.map((p) => p.y)
	return points.length === 0
		? undefined
		: {
				x: Math.min(...xs),
				y: Math.min(...ys),
				width: Math.max(...xs) - Math.min(...xs),
				height: Math.max(...ys) - Math.min(...ys),
			}
}
