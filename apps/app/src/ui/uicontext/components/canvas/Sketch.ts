import { elbowPoints, type Point } from "./Geometry.ts"
import { halfway, lineThrough, smoothPieces } from "./Line.ts"
import type { ArrowHead, FillStyle, Shape } from "./Scene.ts"

// Sketch: the paths a canvas draws a shape with, either clean or hand-drawn. Hand-drawn strokes wobble
// and overshoot a little, two passes each, and fills can be hatched; every wobble comes from a random
// sequence seeded by the shape's id, so a shape looks the same on every render, on every machine and
// in an export. Freehand ink becomes a filled outline whose width follows the pointer's speed, which
// reads as pen pressure. Everything here is pure: the viewport draws these paths, and an exporter
// writes the same ones into an SVG file.

/** A small, fast seeded random sequence (mulberry32). */
const sequence = (seed: number) => {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = a
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

/** A stable number for a string: the seed of a shape's wobble. */
export const seedOf = (id: string) => {
	let h = 2166136261
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
	return h >>> 0
}

const r2 = (n: number) => Math.round(n * 100) / 100
const pt = (p: Point) => `${r2(p.x)} ${r2(p.y)}`

type Rand = () => number

/** A value in [-1, 1). */
const spread = (rand: Rand) => rand() * 2 - 1

/**
 * One hand-drawn line from a to b: a cubic bow with ends that miss by a pixel or two. `roughness`
 * scales the wobble; 1 reads as a marker on a whiteboard.
 */
const wobblyLine = (a: Point, b: Point, rand: Rand, roughness: number, move = true) => {
	const len = Math.hypot(b.x - a.x, b.y - a.y)
	if (len === 0) return move ? `M${pt(a)}` : ""
	const off = Math.min(len * 0.04, 2.4) * roughness
	const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len
	const bow = spread(rand) * off * 1.6
	const s = { x: a.x + spread(rand) * off * 0.6, y: a.y + spread(rand) * off * 0.6 }
	const e = { x: b.x + spread(rand) * off * 0.6, y: b.y + spread(rand) * off * 0.6 }
	const c1 = { x: a.x + (b.x - a.x) * (0.3 + spread(rand) * 0.06) + nx * bow, y: a.y + (b.y - a.y) * (0.3 + spread(rand) * 0.06) + ny * bow }
	const c2 = { x: a.x + (b.x - a.x) * (0.7 + spread(rand) * 0.06) + nx * bow * (0.6 + rand() * 0.6), y: a.y + (b.y - a.y) * (0.7 + spread(rand) * 0.06) + ny * bow * (0.6 + rand() * 0.6) }
	return `${move ? `M${pt(s)} ` : ""}C${pt(c1)} ${pt(c2)} ${pt(e)}`
}

/** A hand-drawn line drawn twice, as a marker goes over it again. */
export const sketchLine = (a: Point, b: Point, rand: Rand, roughness = 1) =>
	`${wobblyLine(a, b, rand, roughness)} ${wobblyLine(a, b, rand, roughness * 0.9)}`

/** A smooth closed curve through points (Catmull-Rom as cubic Béziers). */
const closedCurve = (points: ReadonlyArray<Point>, close = true) => {
	const n = points.length
	if (n < 3) return ""
	const at = (i: number) => points[((i % n) + n) % n]!
	let d = `M${pt(at(0))}`
	const end = close ? n : n - 1
	for (let i = 0; i < end; i++) {
		const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2)
		const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
		const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
		d += ` C${pt(c1)} ${pt(c2)} ${pt(p2)}`
	}
	return d
}

/** A hand-drawn ellipse: a loop that wanders a little and overlaps where it closes. */
const sketchEllipse = (cx: number, cy: number, rx: number, ry: number, rand: Rand, roughness: number) => {
	const pass = (lap: number) => {
		const steps = Math.max(9, Math.min(18, Math.round((rx + ry) / 14)))
		const start = rand() * Math.PI * 2
		// a little past the full turn on the first pass, so the ends cross as a pen's do
		const sweep = Math.PI * 2 * (lap === 0 ? 1.06 : 1)
		const points: Array<Point> = []
		for (let i = 0; i <= steps; i++) {
			const t = start + (sweep * i) / steps
			const wob = 1 + spread(rand) * 0.025 * roughness
			points.push({ x: cx + Math.cos(t) * rx * wob, y: cy + Math.sin(t) * ry * wob })
		}
		return closedCurve(points, false)
	}
	return `${pass(0)} ${pass(1)}`
}

const polygonPath = (points: ReadonlyArray<Point>) => `M${points.map(pt).join(" L")} Z`

const roundedRect = (x: number, y: number, w: number, h: number, radius: number) => {
	const r = Math.max(0, Math.min(radius, w / 2, h / 2))
	if (r === 0) return `M${r2(x)} ${r2(y)} H${r2(x + w)} V${r2(y + h)} H${r2(x)} Z`
	return `M${r2(x + r)} ${r2(y)} H${r2(x + w - r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + w)} ${r2(y + r)} V${r2(y + h - r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + w - r)} ${r2(y + h)} H${r2(x + r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(x)} ${r2(y + h - r)} V${r2(y + r)} A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + r)} ${r2(y)} Z`
}

export interface ShapePaths {
	/** the shape's outline as one closed path: its fill and its clip */
	readonly area: string
	/** the outline as drawn: wobbly when sketched */
	readonly stroke: string
	/** hatching lines inside the area, for a hachure or cross-hatch fill */
	readonly hatch: string
}

/** The hatching for a box: parallel lines at a slant, `gap` apart, to be clipped to the shape. */
const hatchLines = (w: number, h: number, gap: number, angle: number, rand: Rand, roughness: number) => {
	const dx = Math.cos(angle), dy = Math.sin(angle)
	const nx = -dy, ny = dx
	const cx = w / 2, cy = h / 2
	const reach = Math.hypot(w, h) / 2 + gap
	const lines: Array<string> = []
	for (let k = -reach; k <= reach; k += gap) {
		const px = cx + nx * k, py = cy + ny * k
		const a = { x: px - dx * reach, y: py - dy * reach }
		const b = { x: px + dx * reach, y: py + dy * reach }
		lines.push(roughness > 0 ? wobblyLine(a, b, rand, roughness * 0.7) : `M${pt(a)} L${pt(b)}`)
	}
	return lines.join(" ")
}

/**
 * The radius a round shape is kept with. A box draws a quarter of its shorter side until that is
 * this much (`shapePaths`), so a small box and a large one both read as round; a diamond, a quarter
 * of each side.
 */
export const ROUND = 32

/** A whiteboard's frame: a plain line round what it holds, in screen pixels, and its name's size. */
export const BOARD_FRAME = { line: 2, radius: 8, name: 14, color: "#BBBBBB", nameColor: "#999999", nameDark: "#7A7A7A" } as const

/** A dashed or dotted line's dashes for its width; none for a solid one. */
export const dashArray = (dash: Shape["dash"], width: number): string | undefined =>
	dash === "dashed" ? `8 ${r2(8 + width)}` : dash === "dotted" ? `1.5 ${r2(6 + width)}` : undefined

/**
 * The paths of a rectangle, ellipse or diamond in its own box (0, 0, w, h), inset by half the stroke so
 * the line sits inside the box as the clean renderer's does.
 */
export const shapePaths = (shape: Pick<Shape, "id" | "kind" | "w" | "h" | "radius" | "strokeWidth" | "fillStyle">, sketch: boolean, roughness = 1): ShapePaths => {
	const rand = sequence(seedOf(shape.id))
	const width = shape.strokeWidth ?? 2
	const i = width / 2
	const w = Math.max(1, shape.w), h = Math.max(1, shape.h)
	const x0 = i, y0 = i, x1 = w - i, y1 = h - i
	const rough = sketch ? roughness : 0
	let area: string
	let stroke: string
	if (shape.kind === "ellipse") {
		const cx = w / 2, cy = h / 2, rx = Math.max(1, w / 2 - i), ry = Math.max(1, h / 2 - i)
		area = `M${r2(cx - rx)} ${r2(cy)} A${r2(rx)} ${r2(ry)} 0 1 0 ${r2(cx + rx)} ${r2(cy)} A${r2(rx)} ${r2(ry)} 0 1 0 ${r2(cx - rx)} ${r2(cy)} Z`
		stroke = sketch ? sketchEllipse(cx, cy, rx, ry, rand, rough) : area
	} else if (shape.kind === "diamond") {
		const pts = [{ x: w / 2, y: y0 }, { x: x1, y: h / 2 }, { x: w / 2, y: y1 }, { x: x0, y: h / 2 }]
		// each side's two ends, pulled in from the corners when they are round
		const cut = (shape.radius ?? 0) > 0 ? 0.25 : 0
		const toward = (p: Point, q: Point) => ({ x: p.x + (q.x - p.x) * cut, y: p.y + (q.y - p.y) * cut })
		const sides = pts.map((p, n) => { const q = pts[(n + 1) % 4]!; return { from: toward(p, q), to: toward(q, p), corner: q } })
		const bend = (n: number) => { const c = pt(sides[n]!.corner); return `C${c} ${c} ${pt(sides[(n + 1) % 4]!.from)}` }
		area = cut === 0 ? polygonPath(pts) : `M${pt(sides[0]!.from)} ${sides.map((s, n) => `L${pt(s.to)} ${bend(n)}`).join(" ")} Z`
		stroke = !sketch ? area : [
			...sides.map((s) => sketchLine(s.from, s.to, rand, rough)),
			...(cut === 0 ? [] : sides.map((s, n) => `M${pt(s.to)} ${bend(n)}`)),
		].join(" ")
	} else {
		const radius = Math.min(shape.radius ?? 0, Math.min(w, h) / 4)
		area = roundedRect(x0, y0, x1 - x0, y1 - y0, radius)
		if (sketch) {
			const c = radius
			const pts = [{ x: x0 + c, y: y0 }, { x: x1 - c, y: y0 }, { x: x1, y: y0 + c }, { x: x1, y: y1 - c }, { x: x1 - c, y: y1 }, { x: x0 + c, y: y1 }, { x: x0, y: y1 - c }, { x: x0, y: y0 + c }]
			const sides = [[0, 1], [2, 3], [4, 5], [6, 7]].map(([a, b]) => sketchLine(pts[a!]!, pts[b!]!, rand, rough))
			const corners = c > 0
				? [[1, 2], [3, 4], [5, 6], [7, 0]].map(([a, b]) => `M${pt(pts[a!]!)} Q${pt({ x: a === 1 || a === 3 ? x1 : x0, y: a === 1 || a === 7 ? y0 : y1 })} ${pt(pts[b!]!)}`)
				: []
			stroke = [...sides, ...corners].join(" ")
		} else stroke = area
	}
	return { area, stroke, hatch: hatching(shape, w, h, rand, rough) }
}

/** The hatching a shape's fill style asks for, in its own box; none for a solid one. */
const hatching = (shape: Pick<Shape, "strokeWidth" | "fillStyle">, w: number, h: number, rand: Rand, rough: number) => {
	const gap = (shape.strokeWidth ?? 2) * 4
	const fill = shape.fillStyle ?? "solid"
	return fill === "hachure" ? hatchLines(w, h, gap, -0.72, rand, rough)
		: fill === "cross-hatch" ? `${hatchLines(w, h, gap, -0.72, rand, rough)} ${hatchLines(w, h, gap, 0.85, rand, rough)}`
		: ""
}

/** The hatching inside a line that goes all the way round, from its box's corner. */
export const loopHatch = (shape: Pick<Shape, "id" | "w" | "h" | "strokeWidth" | "fillStyle">, sketch: boolean, roughness = 1) =>
	hatching(shape, Math.max(1, shape.w), Math.max(1, shape.h), sequence(seedOf(shape.id)), sketch ? roughness : 0)

// --- connectors ---------------------------------------------------------------------------------

/** A curve's pieces as one path. */
const smoothPath = (pieces: ReturnType<typeof smoothPieces>) => `M${pt(pieces[0]![0])}${pieces.map(([, c1, c2, end]) => ` C${pt(c1)} ${pt(c2)} ${pt(end)}`).join("")}`

/** The middle of a polyline's longest run: where its label sits. */
const longestMid = (pts: ReadonlyArray<Point>): Point => {
	let best = { x: (pts[0]!.x + pts[pts.length - 1]!.x) / 2, y: (pts[0]!.y + pts[pts.length - 1]!.y) / 2 }, length = -1
	for (let i = 1; i < pts.length; i++) {
		const p = pts[i - 1]!, q = pts[i]!
		const l = Math.hypot(q.x - p.x, q.y - p.y)
		if (l > length + 0.5) { length = l; best = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } }
	}
	return best
}

/**
 * A connector's path between its ends, by route, and the point its end arrives from. An elbow with
 * waypoints runs through them, so it can go around shapes instead of through them.
 */
export const routePath = (a: Point, b: Point, route: Shape["route"], via?: ReadonlyArray<Point>): { readonly d: string; readonly before: Point; readonly after: Point; readonly mid: Point } => {
	if (route !== "elbow" && via !== undefined && via.length > 0) {
		const mid = halfway(lineThrough(a, via, b, route))
		if (route !== "curved") return { d: [a, ...via, b].map((p, i) => `${i === 0 ? "M" : "L"}${pt(p)}`).join(" "), before: via[via.length - 1]!, after: via[0]!, mid }
		const pieces = smoothPieces([a, ...via, b])
		return { d: smoothPath(pieces), before: pieces[pieces.length - 1]![2], after: pieces[0]![1], mid }
	}
	if (route === "elbow" && via !== undefined && via.length > 0) {
		const pts = elbowPoints(a, via, b)
		return { d: pts.map((p, i) => `${i === 0 ? "M" : "L"}${pt(p)}`).join(" "), before: pts[pts.length - 2]!, after: pts[1]!, mid: longestMid(pts) }
	}
	if (route === "elbow") {
		if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
			const mx = (a.x + b.x) / 2
			return { d: `M${pt(a)} L${r2(mx)} ${r2(a.y)} L${r2(mx)} ${r2(b.y)} L${pt(b)}`, before: { x: mx, y: b.y }, after: { x: mx, y: a.y }, mid: { x: mx, y: (a.y + b.y) / 2 } }
		}
		const my = (a.y + b.y) / 2
		return { d: `M${pt(a)} L${r2(a.x)} ${r2(my)} L${r2(b.x)} ${r2(my)} L${pt(b)}`, before: { x: b.x, y: my }, after: { x: a.x, y: my }, mid: { x: (a.x + b.x) / 2, y: my } }
	}
	if (route === "curved") {
		const dx = Math.max(40, Math.abs(b.x - a.x) / 2)
		const c1 = { x: a.x + dx * Math.sign(b.x - a.x || 1), y: a.y }
		const c2 = { x: b.x - dx * Math.sign(b.x - a.x || 1), y: b.y }
		// the curve's point at t = ½
		const mid = { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
		return { d: `M${pt(a)} C${pt(c1)} ${pt(c2)} ${pt(b)}`, before: c2, after: c1, mid }
	}
	return { d: `M${pt(a)} L${pt(b)}`, before: a, after: b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
}

/** The same route drawn by hand: each straight run wobbles, a curve gets a second, offset pass. */
export const sketchRoute = (id: string, a: Point, b: Point, route: Shape["route"], roughness = 1, via?: ReadonlyArray<Point>) => {
	const rand = sequence(seedOf(id))
	if (route !== "elbow" && via !== undefined && via.length > 0) {
		const pts = [a, ...via, b]
		if (route !== "curved") return pts.slice(1).map((p, i) => sketchLine(pts[i]!, p, rand, roughness)).join(" ")
		// the second pass wanders off the first between the points, and each piece starts where the last one ended
		const pieces = smoothPieces(pts)
		const j = (p: Point, by: number) => ({ x: p.x + spread(rand) * by * roughness, y: p.y + spread(rand) * by * roughness })
		let from = j(a, 1.5)
		const second = pieces.map(([, c1, c2, end]) => {
			const start = from
			from = j(end, 1.5)
			return [start, j(c1, 3), j(c2, 3), from] as const
		})
		return `${smoothPath(pieces)} ${smoothPath(second)}`
	}
	if (route === "elbow" && via !== undefined && via.length > 0) {
		const pts = elbowPoints(a, via, b)
		return pts.slice(1).map((p, i) => sketchLine(pts[i]!, p, rand, roughness * 0.8)).join(" ")
	}
	if (route === "elbow") {
		const across = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
		const m = across ? (a.x + b.x) / 2 : (a.y + b.y) / 2
		const pts = across ? [a, { x: m, y: a.y }, { x: m, y: b.y }, b] : [a, { x: a.x, y: m }, { x: b.x, y: m }, b]
		return pts.slice(1).map((p, i) => sketchLine(pts[i]!, p, rand, roughness * 0.8)).join(" ")
	}
	if (route === "curved") {
		const base = routePath(a, b, route).d
		const j = () => spread(rand) * 1.5 * roughness
		const dx = Math.max(40, Math.abs(b.x - a.x) / 2)
		const c1 = { x: a.x + dx * Math.sign(b.x - a.x || 1) + j() * 3, y: a.y + j() * 3 }
		const c2 = { x: b.x - dx * Math.sign(b.x - a.x || 1) + j() * 3, y: b.y + j() * 3 }
		return `${base} M${r2(a.x + j())} ${r2(a.y + j())} C${pt(c1)} ${pt(c2)} ${r2(b.x + j())} ${r2(b.y + j())}`
	}
	return sketchLine(a, b, rand, roughness)
}

/**
 * The head at `tip`, arriving from `from`: an open arrow, a filled triangle, a dot or a bar. Filled
 * heads report `filled` so the renderer fills them with the stroke color.
 */
export const headPath = (head: ArrowHead, from: Point, tip: Point, width: number): { readonly d: string; readonly filled: boolean } => {
	if (head === "none") return { d: "", filled: false }
	const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
	const size = 8 + width * 2.2
	const at = (a: number, s = size) => ({ x: tip.x - s * Math.cos(angle + a), y: tip.y - s * Math.sin(angle + a) })
	switch (head) {
		case "arrow":
			return { d: `M${pt(at(-Math.PI / 7))} L${pt(tip)} L${pt(at(Math.PI / 7))}`, filled: false }
		case "triangle":
			return { d: `M${pt(at(-Math.PI / 8))} L${pt(tip)} L${pt(at(Math.PI / 8))} Z`, filled: true }
		case "dot": {
			const r = 2.5 + width
			const c = { x: tip.x - r * Math.cos(angle), y: tip.y - r * Math.sin(angle) }
			return { d: `M${r2(c.x - r)} ${r2(c.y)} a${r2(r)} ${r2(r)} 0 1 0 ${r2(r * 2)} 0 a${r2(r)} ${r2(r)} 0 1 0 ${r2(-r * 2)} 0 Z`, filled: true }
		}
		case "bar":
			return { d: `M${pt(at(-Math.PI / 2, size * 0.6))} L${pt(at(Math.PI / 2, size * 0.6))}`, filled: false }
	}
}

// --- freehand ink -------------------------------------------------------------------------------

/**
 * A freehand stroke as a filled outline. The width follows the pointer's speed (slow is heavy, fast
 * is light), eased so it never jumps, and the ends taper: it reads as a pen with pressure.
 */
export const inkOutline = (points: ReadonlyArray<readonly [number, number]>, size: number): string => {
	if (points.length === 0) return ""
	const radius = Math.max(0.75, size / 2)
	if (points.length === 1 || points.every(([x, y]) => x === points[0]![0] && y === points[0]![1])) {
		const [x, y] = points[0]!
		return `M${r2(x - radius)} ${r2(y)} a${r2(radius)} ${r2(radius)} 0 1 0 ${r2(radius * 2)} 0 a${r2(radius)} ${r2(radius)} 0 1 0 ${r2(-radius * 2)} 0 Z`
	}
	// smooth the input once, so the outline's edges don't zigzag on a jittery pointer
	const smooth: Array<Point> = [{ x: points[0]![0], y: points[0]![1] }]
	for (let i = 1; i < points.length - 1; i++) {
		const [ax, ay] = points[i - 1]!, [bx, by] = points[i]!, [cx, cy] = points[i + 1]!
		smooth.push({ x: (ax + bx * 2 + cx) / 4, y: (ay + by * 2 + cy) / 4 })
	}
	smooth.push({ x: points[points.length - 1]![0], y: points[points.length - 1]![1] })
	const n = smooth.length
	const widths: Array<number> = []
	let pressure = 0.6
	for (let i = 0; i < n; i++) {
		const prev = smooth[Math.max(0, i - 1)]!, cur = smooth[i]!
		const speed = Math.hypot(cur.x - prev.x, cur.y - prev.y) / Math.max(1, size)
		const target = Math.max(0.35, Math.min(1, 1.15 - speed * 0.22))
		pressure += (target - pressure) * 0.35
		// taper the first and last few points
		const ends = Math.min(1, (i + 1) / 4, (n - i) / 3)
		widths.push(radius * pressure * (0.45 + 0.55 * ends))
	}
	const left: Array<Point> = [], right: Array<Point> = []
	for (let i = 0; i < n; i++) {
		const a = smooth[Math.max(0, i - 1)]!, b = smooth[Math.min(n - 1, i + 1)]!
		let dx = b.x - a.x, dy = b.y - a.y
		const len = Math.hypot(dx, dy) || 1
		dx /= len; dy /= len
		const p = smooth[i]!, r = widths[i]!
		left.push({ x: p.x - dy * r, y: p.y + dx * r })
		right.push({ x: p.x + dy * r, y: p.y - dx * r })
	}
	const through = (pts: ReadonlyArray<Point>) => {
		let d = ""
		for (let i = 1; i < pts.length - 1; i++) d += ` Q${pt(pts[i]!)} ${r2((pts[i]!.x + pts[i + 1]!.x) / 2)} ${r2((pts[i]!.y + pts[i + 1]!.y) / 2)}`
		return `${d} L${pt(pts[pts.length - 1]!)}`
	}
	const endR = widths[n - 1]!, startR = widths[0]!
	return `M${pt(left[0]!)}${through(left)} A${r2(endR)} ${r2(endR)} 0 0 1 ${pt(right[n - 1]!)}${through([...right].reverse())} A${r2(startR)} ${r2(startR)} 0 0 1 ${pt(left[0]!)} Z`
}

/**
 * Fonts a sketch can use, by name. The first is the hand-drawn one. Each stack starts with the font
 * the app brings (entry.ts) and goes on to what a machine may have.
 */
export const sketchFonts = {
	hand: "\"Comic Neue\", \"Chalkboard SE\", \"Segoe Print\", \"Bradley Hand\", \"Comic Sans MS\", cursive",
	sans: "\"Nunito Variable\", Nunito, Inter, ui-sans-serif, system-ui, sans-serif",
	mono: "\"Comic Mono\", ui-monospace, \"SF Mono\", Menlo, Consolas, monospace",
} as const

/** How far apart a sketch's lines of words sit, in every font: a multiple of the size. */
export const SKETCH_LEADING = 1.25

export type { ArrowHead, FillStyle }

/** How tall a note must be to hold `text`: it grows past square as lines wrap, and never below. */
export const stickyHeight = (shape: Pick<Shape, "w" | "font">, text: string) => Math.max(shape.w, Math.ceil(stickyTextHeight(shape, text) + 40))

/** How tall a note's wrapped text runs, without the note's padding. */
export const stickyTextHeight = (shape: Pick<Shape, "w" | "font">, text: string) => {
	const size = shape.font?.size ?? 18
	const perLine = Math.max(1, Math.floor((shape.w - 32) / (size * 0.52)))
	const lines = text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0)
	return lines * size * (shape.font?.lineHeight ?? 1.35)
}

/** A connector's label: its lines, and the box they need, at `size`. */
export const labelBox = (text: string, size: number) => {
	const lines = text.split("\n")
	return { lines, w: Math.max(...lines.map((l) => l.length)) * size * 0.56 + 12, h: lines.length * size * 1.25 + 6 }
}

/** How thick freehand ink draws for a stroke width: a pen's line, a little heavier than a shape's. */
export const inkSize = (width: number) => width * 1.6 + 1
