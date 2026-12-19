import { Schema } from "effect"

// Plain geometry for an infinite canvas: points and axis-aligned boxes in world units, and the few
// operations every tool needs. Everything here is pure, so `update` and tests can use it freely.

export const Point = /* @__PURE__ */ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
export type Point = typeof Point.Type

export const Box = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
})
export type Box = typeof Box.Type

export const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h })

/** The box two corners span, in either order. */
export const boxFromPoints = (a: Point, b: Point): Box => ({
	x: Math.min(a.x, b.x),
	y: Math.min(a.y, b.y),
	w: Math.abs(b.x - a.x),
	h: Math.abs(b.y - a.y),
})

/** The smallest box around every box; null for none. */
export const union = (boxes: ReadonlyArray<Box>): Box | null => {
	if (boxes.length === 0) {
		return null
	}
	let x0 = Infinity,
		y0 = Infinity,
		x1 = -Infinity,
		y1 = -Infinity
	for (const b of boxes) {
		x0 = Math.min(x0, b.x)
		y0 = Math.min(y0, b.y)
		x1 = Math.max(x1, b.x + b.w)
		y1 = Math.max(y1, b.y + b.h)
	}
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * The boxes that make up the body of a scene, as indices into `boxes`: every group of boxes within
 * `reach` of each other, except a group left far from the rest with a tenth of the biggest group's
 * boxes or fewer (a note dropped far off in a corner). Fitting to them opens on the content.
 */
export const mainCluster = (boxes: ReadonlyArray<Box>, reach = 2000): ReadonlyArray<number> => {
	const all = boxes.map((_, i) => i)
	if (boxes.length < 2) {
		return all
	}
	const parent = [...all]
	const find = (i: number): number => {
		for (let up = parent[i]; up !== undefined && up !== i; up = parent[i]) {
			const next = parent[up] ?? up
			parent[i] = next
			i = next
		}
		return i
	}
	const join = (a: number, b: number) => {
		const ra = find(a),
			rb = find(b)
		if (ra !== rb) {
			parent[rb] = ra
		}
	}
	// boxes join through the grid cells, `reach` wide, that they cover or touch
	const cells = new Map<string, number>()
	const big: Array<number> = []
	for (const [i, b] of boxes.entries()) {
		const x0 = Math.floor(b.x / reach),
			x1 = Math.floor((b.x + b.w) / reach)
		const y0 = Math.floor(b.y / reach),
			y1 = Math.floor((b.y + b.h) / reach)
		// a box many screens wide joins what it's near directly, below
		if ((x1 - x0 + 1) * (y1 - y0 + 1) > 1024) {
			big.push(i)
			continue
		}
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) {
				const key = `${x},${y}`
				const there = cells.get(key)
				if (there === undefined) {
					cells.set(key, i)
				} else {
					join(there, i)
				}
			}
		}
	}
	for (const [key, i] of cells) {
		const [x = 0, y = 0] = key.split(",").map(Number)
		for (let dx = -1; dx <= 1; dx++) {
			for (let dy = -1; dy <= 1; dy++) {
				const there = cells.get(`${x + dx},${y + dy}`)
				if (there !== undefined) {
					join(i, there)
				}
			}
		}
	}
	for (const i of big) {
		const own = boxes[i]
		if (own === undefined) {
			continue
		}
		const near = expand(own, reach)
		for (const j of all) {
			if (j !== i && intersects(near, boxes[j] ?? near)) {
				join(i, j)
			}
		}
	}
	const counts = new Map<number, number>()
	for (const i of all) {
		counts.set(find(i), (counts.get(find(i)) ?? 0) + 1)
	}
	if (counts.size === 1) {
		return all
	}
	const most = Math.max(...counts.values())
	return all.filter((i) => (counts.get(find(i)) ?? 0) * 10 > most)
}

export const intersects = (a: Box, b: Box) =>
	a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
export const containsBox = (outer: Box, inner: Box) =>
	inner.x >= outer.x &&
	inner.y >= outer.y &&
	inner.x + inner.w <= outer.x + outer.w &&
	inner.y + inner.h <= outer.y + outer.h
export const containsPoint = (b: Box, p: Point) =>
	p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
export const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const translate = (b: Box, dx: number, dy: number): Box => ({
	...b,
	x: b.x + dx,
	y: b.y + dy,
})
export const expand = (b: Box, by: number): Box => ({
	x: b.x - by,
	y: b.y - by,
	w: b.w + by * 2,
	h: b.h + by * 2,
})

/** `p` turned by `degrees` around `origin`. */
export const rotatePoint = (p: Point, origin: Point, degrees: number): Point => {
	if (degrees === 0) {
		return p
	}
	const r = (degrees * Math.PI) / 180
	const cos = Math.cos(r),
		sin = Math.sin(r)
	const dx = p.x - origin.x,
		dy = p.y - origin.y
	return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos }
}

/** The axis-aligned box around `b` turned by `degrees` around its centre. */
export const rotatedBounds = (b: Box, degrees: number): Box => {
	if (degrees % 360 === 0) {
		return b
	}
	const c = center(b)
	const corners = [
		{ x: b.x, y: b.y },
		{ x: b.x + b.w, y: b.y },
		{ x: b.x + b.w, y: b.y + b.h },
		{ x: b.x, y: b.y + b.h },
	].map((p) => rotatePoint(p, c, degrees))
	return union(corners.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))) ?? b
}

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

/** Where the ray from `b`'s centre toward `toward` leaves `b`, with a little gap: an arrow's end on a shape. */
export const edgePoint = (b: Box, toward: Point, gap = 6): Point => {
	const c = center(b)
	const dx = toward.x - c.x,
		dy = toward.y - c.y
	if (dx === 0 && dy === 0) {
		return c
	}
	const sx = dx === 0 ? Infinity : (b.w / 2 + gap) / Math.abs(dx)
	const sy = dy === 0 ? Infinity : (b.h / 2 + gap) / Math.abs(dy)
	const s = Math.min(sx, sy)
	return { x: c.x + dx * s, y: c.y + dy * s }
}

/** Rounds to a pixel grid; inspectors show whole numbers and two decimals at most. */
export const round = (n: number, places = 2) => {
	const f = 10 ** places
	return Math.round(n * f) / f
}

/**
 * A smooth SVG path through freehand points: quadratic curves between midpoints, which reads as ink
 * without the cost of fitting splines on every move.
 */
export const inkPath = (points: ReadonlyArray<readonly [number, number]>) => {
	const [first] = points
	if (first === undefined) {
		return ""
	}
	if (points.length < 3) {
		return (
			`M${first[0]} ${first[1]}` +
			points
				.slice(1)
				.map(([x, y]) => ` L${x} ${y}`)
				.join("")
		)
	}
	let d = `M${first[0]} ${first[1]}`
	for (let i = 1; i < points.length - 1; i++) {
		const [x0, y0] = points[i] ?? first
		const [x1, y1] = points[i + 1] ?? first
		d += ` Q${x0} ${y0} ${(x0 + x1) / 2} ${(y0 + y1) / 2}`
	}
	const [lx, ly] = points.at(-1) ?? first
	return `${d} L${lx} ${ly}`
}

/** Drops points closer than `min` to the last kept one, so a slow stroke doesn't grow without end. */
export const thinPoints = (points: ReadonlyArray<readonly [number, number]>, min: number) => {
	const kept: Array<readonly [number, number]> = []
	for (const p of points) {
		const last = kept.at(-1)
		if (last === undefined || Math.hypot(p[0] - last[0], p[1] - last[1]) >= min) {
			kept.push(p)
		}
	}
	const end = points.at(-1)
	if (end !== undefined && kept.at(-1) !== end) {
		kept.push(end)
	}
	return kept
}

/** Whether the segment a→b passes within `r` of `p`: the eraser's test against a stroke. */
export const nearSegment = (p: Point, a: Point, b: Point, r: number) => {
	const dx = b.x - a.x,
		dy = b.y - a.y
	const len = dx * dx + dy * dy
	const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
	return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= r
}

/**
 * An elbow through waypoints, square at every corner: when an end has moved off its waypoint's line,
 * a corner is added so the run stays horizontal or vertical.
 */
export const elbowPoints = (
	a: Point,
	via: ReadonlyArray<Point>,
	b: Point,
): ReadonlyArray<Point> => {
	const out: Array<Point> = [a]
	const step = (p: Point) => {
		const q = out.at(-1) ?? a
		if (Math.abs(q.x - p.x) > 0.5 && Math.abs(q.y - p.y) > 0.5) {
			out.push(Math.abs(p.x - q.x) >= Math.abs(p.y - q.y) ? { x: p.x, y: q.y } : { x: q.x, y: p.y })
		}
		out.push(p)
	}
	for (const p of via) {
		step(p)
	}
	step(b)
	return out
}
