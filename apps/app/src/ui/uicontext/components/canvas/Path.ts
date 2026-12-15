import { nearSegment } from "./Geometry.ts"
import type { Point } from "./Geometry.ts"
import type { FillRule, PathNode, VectorPath } from "./Scene.ts"

// Vector paths, as the pen tool draws them: nodes joined by straight runs or cubic curves, open or
// closed. Pure and host-free: the browser's canvas, the phone's and the SVG export draw the same
// `d`, and hit-testing reads the same curve.

const n2 = (v: number) => Math.round(v * 100) / 100

const handle = (node: PathNode, side: "in" | "out"): Point => {
	const h = node[side]
	return h === undefined ? { x: node.x, y: node.y } : { x: node.x + h.x, y: node.y + h.y }
}

/** The runs of a path, each from one node to the next: its ends and the two control points. */
const segments = (path: VectorPath) => {
	const { nodes } = path
	const count = path.closed ? nodes.length : nodes.length - 1
	return Array.from({ length: Math.max(0, count) }, (_, i) => {
		const a = nodes[i]!,
			b = nodes[(i + 1) % nodes.length]!
		return {
			a,
			b,
			c1: handle(a, "out"),
			c2: handle(b, "in"),
			curved: a.out !== undefined || b.in !== undefined,
		}
	})
}

/** SVG path data, in the shape's own units, from its corner. */
export const pathData = (path: VectorPath): string => {
	const first = path.nodes[0]
	if (first === undefined) {
		return ""
	}
	const all = segments(path)
	// Z draws a closed path's last straight run back to the start
	const shown =
		path.closed && all.length > 0 && !all[all.length - 1]!.curved ? all.slice(0, -1) : all
	const runs = shown.map(({ b, c1, c2, curved }) =>
		curved
			? `C${n2(c1.x)} ${n2(c1.y)} ${n2(c2.x)} ${n2(c2.y)} ${n2(b.x)} ${n2(b.y)}`
			: `L${n2(b.x)} ${n2(b.y)}`,
	)
	return `M${n2(first.x)} ${n2(first.y)}${runs.length > 0 ? ` ${runs.join(" ")}` : ""}${path.closed ? " Z" : ""}`
}

/** The path as points close enough to the curve for hit-testing and bounds. */
export const flattenPath = (path: VectorPath, steps = 16): ReadonlyArray<Point> => {
	const first = path.nodes[0]
	if (first === undefined) {
		return []
	}
	const out: Array<Point> = [{ x: first.x, y: first.y }]
	for (const { a, b, c1, c2, curved } of segments(path)) {
		if (!curved) {
			out.push({ x: b.x, y: b.y })
			continue
		}
		for (let i = 1; i <= steps; i++) {
			const t = i / steps,
				u = 1 - t
			out.push({
				x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
				y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
			})
		}
	}
	return out
}

/** The box the drawn curve fills, not its handles. */
export const pathBounds = (path: VectorPath) => {
	const pts = flattenPath(path, 32)
	if (pts.length === 0) {
		return { x: 0, y: 0, w: 0, h: 0 }
	}
	const xs = pts.map((p) => p.x),
		ys = pts.map((p) => p.y)
	const x = Math.min(...xs),
		y = Math.min(...ys)
	return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Nodes in the world, moved so the shape's corner is at the curve's top left: the shape to create. */
export const placePath = (path: VectorPath) => {
	const { path: placed, more: _, ...box } = placeOutlines([path])
	return { ...box, path: placed }
}

/** A compound path's outlines: the first, and the others it fills with by its rule. */
export const outlinesOf = (shape: {
	readonly path?: VectorPath | undefined
	readonly subpaths?: ReadonlyArray<VectorPath> | undefined
}): ReadonlyArray<VectorPath> =>
	shape.path === undefined ? [] : [shape.path, ...(shape.subpaths ?? [])]

/** SVG path data for every outline, one after another, so a fill rule can cut holes. */
export const outlinesData = (paths: ReadonlyArray<VectorPath>): string =>
	paths
		.map(pathData)
		.filter((d) => d !== "")
		.join(" ")

/**
 * Outlines in the world, moved together so the shape's corner is at their top left: the first as
 * `path`, the rest as `more`, for a compound path to create.
 */
export const placeOutlines = (paths: ReadonlyArray<VectorPath>) => {
	const boxes = paths.map(pathBounds)
	const x = Math.floor(Math.min(...boxes.map((b) => b.x))),
		y = Math.floor(Math.min(...boxes.map((b) => b.y)))
	const right = Math.max(...boxes.map((b) => b.x + b.w)),
		bottom = Math.max(...boxes.map((b) => b.y + b.h))
	const moved = paths.map((path) => ({
		...path,
		nodes: path.nodes.map((n) => ({ ...n, x: n2(n.x - x), y: n2(n.y - y) })),
	}))
	return {
		x,
		y,
		w: Math.max(1, Math.ceil(right) - x),
		h: Math.max(1, Math.ceil(bottom) - y),
		path: moved[0]!,
		more: moved.slice(1),
	}
}

// how many times an outline winds around a point, counting its direction: + one way, - the other
const winding = (pts: ReadonlyArray<Point>, p: Point) => {
	let turns = 0
	for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
		const a = pts[j]!,
			b = pts[i]!
		const cross = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)
		if (a.y <= p.y && b.y > p.y && cross > 0) {
			turns++
		} else if (a.y > p.y && b.y <= p.y && cross < 0) {
			turns--
		}
	}
	return turns
}

/**
 * Whether a point, in the shape's own units, lands on the outlines: within `reach` of a line, or
 * inside them when they're filled, by the fill rule: `evenodd` leaves a hole where outlines
 * overlap an odd way; `nonzero` (the default) only where one runs against another.
 */
export const hitsOutlines = (
	paths: ReadonlyArray<VectorPath>,
	p: Point,
	reach: number,
	filled: boolean,
	rule: FillRule = "nonzero",
): boolean => {
	const flat = paths.map((path) => ({ path, pts: flattenPath(path) }))
	for (const { pts } of flat) {
		for (let i = 1; i < pts.length; i++) {
			if (nearSegment(p, pts[i - 1]!, pts[i]!, reach)) {
				return true
			}
		}
	}
	if (!filled) {
		return false
	}
	const turns = flat
		.filter(({ path, pts }) => path.closed && pts.length > 2)
		.map(({ pts }) => winding(pts, p))
	const total = turns.reduce((a, b) => a + b, 0)
	return rule === "evenodd"
		? turns.reduce((odd, t) => odd !== (Math.abs(t) % 2 === 1), false)
		: total !== 0
}

/**
 * Whether a point, in the shape's own units, lands on the path: within `reach` of its line, or
 * inside it when it's closed and filled.
 */
export const hitsPath = (path: VectorPath, p: Point, reach: number, filled: boolean): boolean =>
	hitsOutlines([path], p, reach, filled)

/** The node a press lands on, by index, within `reach`; -1 for none. */
export const nodeAt = (nodes: ReadonlyArray<PathNode>, p: Point, reach: number) =>
	nodes.findIndex((n) => Math.hypot(n.x - p.x, n.y - p.y) <= reach)

/** A node whose handles mirror: dragged out to `to`, the curve leaves towards it and arrives from the other side. */
export const smoothNode = (node: PathNode, to: Point): PathNode => {
	const dx = to.x - node.x,
		dy = to.y - node.y
	if (Math.hypot(dx, dy) < 0.5) {
		return { x: node.x, y: node.y }
	}
	return { x: node.x, y: node.y, out: { x: dx, y: dy }, in: { x: -dx, y: -dy } }
}

/** What a press on a path being edited takes: a node, or one of its handles. */
export type PathPart = "node" | "in" | "out"

/** The node or handle under a point, handles first since they sit over the curve; null for none. */
export const partAt = (
	nodes: ReadonlyArray<PathNode>,
	p: Point,
	reach: number,
): { readonly node: number; readonly part: PathPart } | null => {
	for (let i = 0; i < nodes.length; i++) {
		const n = nodes[i]!
		for (const part of ["out", "in"] as const) {
			const h = n[part]
			if (h !== undefined && Math.hypot(n.x + h.x - p.x, n.y + h.y - p.y) <= reach) {
				return { node: i, part }
			}
		}
	}
	const node = nodeAt(nodes, p, reach)
	return node < 0 ? null : { node, part: "node" }
}

/**
 * A node with a part dragged to `to`: the node carries its handles along; a handle turns the curve,
 * and its partner mirrors it unless `mirror` is off.
 */
export const dragPart = (node: PathNode, part: PathPart, to: Point, mirror: boolean): PathNode => {
	if (part === "node") {
		return { ...node, x: to.x, y: to.y }
	}
	const h = { x: to.x - node.x, y: to.y - node.y }
	const other = part === "out" ? "in" : "out"
	return {
		...node,
		[part]: h,
		...(mirror && node[other] !== undefined && { [other]: { x: 0 - h.x, y: 0 - h.y } }),
	}
}

/** A corner node made smooth, its handles along its neighbours' line, or a smooth node made a corner. */
export const toggleSmooth = (path: VectorPath, i: number): PathNode => {
	const n = path.nodes[i]!
	if (n.in !== undefined || n.out !== undefined) {
		return { x: n.x, y: n.y }
	}
	const count = path.nodes.length
	const prev = path.nodes[path.closed ? (i - 1 + count) % count : Math.max(0, i - 1)]!
	const next = path.nodes[path.closed ? (i + 1) % count : Math.min(count - 1, i + 1)]!
	const dx = (next.x - prev.x) / 4,
		dy = (next.y - prev.y) / 4
	return smoothNode(n, { x: n.x + dx, y: n.y + dy })
}
