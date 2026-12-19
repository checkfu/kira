import type { Box } from "@kira/board/SketchGeometry"

// Smart guides: while a selection moves or resizes, its edges and centre snap to the edges and
// centres of the shapes around it, equal gaps snap to each other, and the lines that explain the
// snap are returned for the overlay to draw. Pure: the viewport passes boxes in world units and a
// threshold in world units (a few screen pixels divided by the zoom).

/** A line to draw: an alignment guide across the shapes that line up. */
export interface Guide {
	readonly axis: "x" | "y"
	/** where the line is on its axis */
	readonly at: number
	readonly from: number
	readonly to: number
}

/** A size as a guide's label shows it: whole, with thousands separated. */
export const formatSize = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n))

/** An equal gap, marked on each side with its size. */
export interface Gap {
	readonly axis: "x" | "y"
	readonly from: number
	readonly to: number
	/** the cross-axis position of the marker */
	readonly at: number
	readonly size: number
}

export interface SnapResult {
	readonly dx: number
	readonly dy: number
	readonly guides: ReadonlyArray<Guide>
	readonly gaps: ReadonlyArray<Gap>
}

type Edge = "start" | "center" | "end"
const edges = (b: Box, axis: "x" | "y"): ReadonlyArray<readonly [Edge, number]> =>
	axis === "x"
		? [
				["start", b.x],
				["center", b.x + b.w / 2],
				["end", b.x + b.w],
			]
		: [
				["start", b.y],
				["center", b.y + b.h / 2],
				["end", b.y + b.h],
			]

const span = (b: Box, axis: "x" | "y") =>
	axis === "x" ? ([b.y, b.y + b.h] as const) : ([b.x, b.x + b.w] as const)

/** A line a box snaps to on one axis: a ruler guide at `at`. */
export interface SnapLine {
	readonly axis: "x" | "y"
	readonly at: number
}

/** The smallest move on one axis that lines up an edge of `moving` with an edge of a target, or a line. */
const bestOffset = (
	moving: Box,
	targets: ReadonlyArray<Box>,
	axis: "x" | "y",
	threshold: number,
	only?: ReadonlyArray<Edge>,
	lines: ReadonlyArray<SnapLine> = [],
) => {
	let best: number | null = null
	const at = [
		...targets.flatMap((t) => edges(t, axis).map(([, v]) => v)),
		...lines.flatMap((l) => (l.axis === axis ? [l.at] : [])),
	]
	for (const [edge, value] of edges(moving, axis)) {
		if (only !== undefined && !only.includes(edge)) {
			continue
		}
		for (const target of at) {
			const d = target - value
			if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) {
				best = d
			}
		}
	}
	return best
}

/** The guides for a box already in place: every target edge that its edges sit on. */
export const guidesFor = (
	b: Box,
	targets: ReadonlyArray<Box>,
	epsilon = 0.01,
): ReadonlyArray<Guide> => {
	const out: Array<Guide> = []
	for (const axis of ["x", "y"] as const) {
		for (const [, value] of edges(b, axis)) {
			const hits = targets.filter((t) =>
				edges(t, axis).some(([, v]) => Math.abs(v - value) < epsilon),
			)
			if (hits.length === 0) {
				continue
			}
			const all = [b, ...hits].map((x) => span(x, axis))
			out.push({
				axis,
				at: value,
				from: Math.min(...all.map((s) => s[0])),
				to: Math.max(...all.map((s) => s[1])),
			})
		}
	}
	return out
}

const overlaps = (a: readonly [number, number], b: readonly [number, number]) =>
	a[0] < b[1] && b[0] < a[1]

/**
 * Equal spacing on one axis: when `b` sits between two neighbours, or beside one with another gap
 * of the same size beyond it, the offset that evens the gaps, and the markers.
 */
const equalGaps = (
	b: Box,
	targets: ReadonlyArray<Box>,
	axis: "x" | "y",
	threshold: number,
): { readonly d: number; readonly gaps: ReadonlyArray<Gap> } | null => {
	const pos = (x: Box) => (axis === "x" ? x.x : x.y)
	const size = (x: Box) => (axis === "x" ? x.w : x.h)
	const cross = span(b, axis)
	const inLine = targets.filter((t) => overlaps(span(t, axis), cross))
	const before = inLine
		.filter((t) => pos(t) + size(t) <= pos(b) + threshold)
		.sort((p, q) => pos(q) + size(q) - (pos(p) + size(p)))
	const after = inLine
		.filter((t) => pos(t) >= pos(b) + size(b) - threshold)
		.sort((p, q) => pos(p) - pos(q))
	const a = before[0],
		c = after[0]
	const mid = (x: Box, y: Box) => {
		const s0 = span(x, axis),
			s1 = span(y, axis)
		return (Math.max(s0[0], s1[0]) + Math.min(s0[1], s1[1])) / 2
	}
	if (a !== undefined && c !== undefined) {
		const left = pos(b) - (pos(a) + size(a))
		const right = pos(c) - (pos(b) + size(b))
		const d = (right - left) / 2
		if (Math.abs(d) <= threshold) {
			const g = (left + right) / 2
			const start = pos(a) + size(a)
			return {
				d,
				gaps: [
					{ axis, from: start, to: start + g, at: mid(a, b), size: g },
					{ axis, from: start + g + size(b), to: pos(c), at: mid(b, c), size: g },
				],
			}
		}
	}
	// a repeated gap: a, then a2 beyond it, at the same spacing
	if (a !== undefined) {
		const a2 = inLine
			.filter((t) => t !== a && pos(t) + size(t) <= pos(a))
			.sort((p, q) => pos(q) + size(q) - (pos(p) + size(p)))[0]
		if (a2 !== undefined) {
			const g = pos(a) - (pos(a2) + size(a2))
			const d = pos(a) + size(a) + g - pos(b)
			if (g > 0 && Math.abs(d) <= threshold) {
				return {
					d,
					gaps: [
						{ axis, from: pos(a2) + size(a2), to: pos(a), at: mid(a2, a), size: g },
						{ axis, from: pos(a) + size(a), to: pos(a) + size(a) + g, at: mid(a, b), size: g },
					],
				}
			}
		}
	}
	return null
}

/**
 * Snaps a moving box to its neighbours. Edge alignment wins over equal spacing on an axis when both
 * are in reach, since it's the stronger cue.
 */
export const snapMove = (
	moving: Box,
	targets: ReadonlyArray<Box>,
	threshold: number,
	lines: ReadonlyArray<SnapLine> = [],
): SnapResult => {
	const ex = bestOffset(moving, targets, "x", threshold, undefined, lines)
	const ey = bestOffset(moving, targets, "y", threshold, undefined, lines)
	const gx = ex === null ? equalGaps(moving, targets, "x", threshold) : null
	const gy = ey === null ? equalGaps(moving, targets, "y", threshold) : null
	const dx = ex ?? gx?.d ?? 0
	const dy = ey ?? gy?.d ?? 0
	const placed = { ...moving, x: moving.x + dx, y: moving.y + dy }
	const guides = guidesFor(placed, targets).filter((g) =>
		g.axis === "x" ? ex !== null : ey !== null,
	)
	return { dx, dy, guides, gaps: [...(gx?.gaps ?? []), ...(gy?.gaps ?? [])] }
}

/** A box after its moved edges snapped, with the guides and gaps that show why. */
interface SnappedEdges {
	readonly box: Box
	readonly guides: ReadonlyArray<Guide>
	readonly gaps: ReadonlyArray<Gap>
}

/**
 * Snaps the edges a resize moves. `moved` says which edges the handle drags; the others stay put.
 * An edge lines up with a neighbour's edge or centre first; failing that, the size matches the
 * nearest neighbour's, and both get a size line.
 */
export const snapEdges = (
	b: Box,
	targets: ReadonlyArray<Box>,
	threshold: number,
	moved: { readonly x: "start" | "end" | null; readonly y: "start" | "end" | null },
	lines: ReadonlyArray<SnapLine> = [],
): SnappedEdges => {
	let { x, y, w, h } = b
	const matched: Array<{ readonly axis: "x" | "y"; readonly target: Box }> = []
	// how far the moved edge goes: to a neighbour's edge, else to give the nearest neighbour's size
	const offset = (axis: "x" | "y", side: "start" | "end") => {
		const d = bestOffset(b, targets, axis, threshold, [side], lines)
		if (d !== null) {
			return d
		}
		const size = axis === "x" ? b.w : b.h
		const of = (t: Box) => (axis === "x" ? t.w : t.h)
		const match = targets
			.filter((t) => Math.abs(of(t) - size) <= threshold)
			.toSorted((p, q) => Math.abs(of(p) - size) - Math.abs(of(q) - size))[0]
		if (match === undefined) {
			return null
		}
		matched.push({ axis, target: match })
		return side === "end" ? of(match) - size : size - of(match)
	}
	if (moved.x !== null) {
		const d = offset("x", moved.x)
		if (d !== null) {
			if (moved.x === "start") {
				x += d
				w -= d
			} else {
				w += d
			}
		}
	}
	if (moved.y !== null) {
		const d = offset("y", moved.y)
		if (d !== null) {
			if (moved.y === "start") {
				y += d
				h -= d
			} else {
				h += d
			}
		}
	}
	const next = { x, y, w, h }
	const guides = guidesFor(next, targets).filter((g) => {
		const side = g.axis === "x" ? moved.x : moved.y
		if (side === null) {
			return false
		}
		const value =
			g.axis === "x"
				? side === "start"
					? next.x
					: next.x + next.w
				: side === "start"
					? next.y
					: next.y + next.h
		return Math.abs(g.at - value) < 0.01
	})
	// a size line above each box (beside it, for heights)
	const off = threshold * 2
	const gaps = matched.flatMap(({ axis, target }) =>
		[next, target].map((o): Gap =>
			axis === "x"
				? { axis, from: o.x, to: o.x + o.w, at: o.y - off, size: o.w }
				: { axis, from: o.y, to: o.y + o.h, at: o.x - off, size: o.h },
		),
	)
	return { box: next, guides, gaps }
}

/** A measure at the nearest line of a grid of `cell`s. */
export const onGrid = (v: number, cell: number) => Math.round(v / cell) * cell

/** A red measurement: a gap between two boxes on one axis, with its length. */
export interface Measure {
	readonly axis: "x" | "y"
	readonly from: number
	readonly to: number
	readonly at: number
	readonly size: number
}

/**
 * The distances from `a` to `b` (Alt held over another shape). When `b` contains `a`, the four
 * distances to its inner edges; otherwise the gaps between them on each axis where they're apart.
 */
export const measureBetween = (a: Box, b: Box): ReadonlyArray<Measure> => {
	const out: Array<Measure> = []
	const cy = a.y + a.h / 2,
		cx = a.x + a.w / 2
	const inside = a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
	if (inside) {
		out.push(
			{ axis: "x", from: b.x, to: a.x, at: cy, size: a.x - b.x },
			{ axis: "x", from: a.x + a.w, to: b.x + b.w, at: cy, size: b.x + b.w - (a.x + a.w) },
			{ axis: "y", from: b.y, to: a.y, at: cx, size: a.y - b.y },
			{ axis: "y", from: a.y + a.h, to: b.y + b.h, at: cx, size: b.y + b.h - (a.y + a.h) },
		)
		return out.filter((m) => m.size > 0)
	}
	if (b.x >= a.x + a.w) {
		out.push({ axis: "x", from: a.x + a.w, to: b.x, at: cy, size: b.x - (a.x + a.w) })
	} else if (a.x >= b.x + b.w) {
		out.push({ axis: "x", from: b.x + b.w, to: a.x, at: cy, size: a.x - (b.x + b.w) })
	}
	if (b.y >= a.y + a.h) {
		out.push({ axis: "y", from: a.y + a.h, to: b.y, at: cx, size: b.y - (a.y + a.h) })
	} else if (a.y >= b.y + b.h) {
		out.push({ axis: "y", from: b.y + b.h, to: a.y, at: cx, size: a.y - (b.y + b.h) })
	}
	return out
}

/** A label's rough size on screen: small tabular digits with a little padding. */
export const labelSize = (text: string) => ({ w: text.length * 6.6 + 10, h: 16 })

/**
 * Where a distance's label centres on screen: on its line, unless it would cover the size pill under
 * the selection (a short gap below it). Then a vertical line's label moves to the pill's side, and
 * a horizontal one's below it.
 */
export const measureLabelAt = (
	m: Measure,
	mid: { readonly x: number; readonly y: number },
	label: { readonly w: number; readonly h: number },
	pill: Box | null,
) => {
	if (pill === null) {
		return mid
	}
	const gap = 4
	const apart =
		mid.x + label.w / 2 + gap <= pill.x ||
		mid.x - label.w / 2 - gap >= pill.x + pill.w ||
		mid.y + label.h / 2 + gap <= pill.y ||
		mid.y - label.h / 2 - gap >= pill.y + pill.h
	if (apart) {
		return mid
	}
	return m.axis === "y"
		? { x: pill.x + pill.w + gap + label.w / 2, y: mid.y }
		: { x: mid.x, y: pill.y + pill.h + gap + label.h / 2 }
}

type Side = "left" | "right" | "top" | "bottom"

/**
 * The distance from each of `sides` of a box being moved or resized to the nearest edge beyond it:
 * a neighbour's facing edge, or the inner edge of a frame around it. Only edges across from the box
 * count, so a hint always measures empty space a person can see.
 */
export const nearestGaps = (
	b: Box,
	targets: ReadonlyArray<Box>,
	sides: ReadonlyArray<Side>,
): ReadonlyArray<Measure> => {
	const out: Array<Measure> = []
	for (const side of sides) {
		const axis = side === "left" || side === "right" ? "x" : "y"
		const forward = side === "right" || side === "bottom"
		const edge = axis === "x" ? (forward ? b.x + b.w : b.x) : forward ? b.y + b.h : b.y
		const cross = span(b, axis)
		let best: { readonly at: number; readonly mid: number } | null = null
		for (const t of targets) {
			const tc = span(t, axis)
			if (!overlaps(tc, cross)) {
				continue
			}
			const [start, end] = axis === "x" ? [t.x, t.x + t.w] : [t.y, t.y + t.h]
			// a neighbour's near edge beyond the side, or a frame's inner edge around it
			const candidates = forward
				? [start, end].filter((v) => v >= edge)
				: [start, end].filter((v) => v <= edge)
			for (const at of candidates) {
				if (best !== null && Math.abs(at - edge) >= Math.abs(best.at - edge)) {
					continue
				}
				best = { at, mid: (Math.max(tc[0], cross[0]) + Math.min(tc[1], cross[1])) / 2 }
			}
		}
		if (best === null || Math.abs(best.at - edge) < 0.5) {
			continue
		}
		const [from, to] = forward ? [edge, best.at] : [best.at, edge]
		out.push({ axis, from, to, at: best.mid, size: to - from })
	}
	return out
}
