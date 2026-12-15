import type { Measure } from "./Measure.ts"
import { SNAP_REACH, snapped } from "./Snap.ts"
import type { Snapped } from "./Snap.ts"

// Equal spacing: a carried layer also snaps to where it is as far from one layer as that is from
// the next, or halfway between two, and the gaps that match are shown with how wide they are.

interface Box {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

type Axis = "x" | "y"

/** A box along one axis, and across it. */
const alongAxis = (box: Box, axis: Axis) =>
	axis === "x"
		? { start: box.x, end: box.x + box.width, near: box.y, far: box.y + box.height }
		: { start: box.y, end: box.y + box.height, near: box.x, far: box.x + box.width }
type Run = ReturnType<typeof alongAxis>

/** How unlike two gaps may be and still look the same: less than a pixel. */
const SAME = 0.6

/**
 * The layers in a row with the one carried: those it shares part of its breadth with, the two
 * nearest before its middle and the two after, nearest first, each clear of the last.
 */
const rowOf = (moving: Run, beside: ReadonlyArray<Run>) => {
	const middle = (moving.start + moving.end) / 2
	const level = beside.filter(
		(each) => each.end > each.start && each.near < moving.far && each.far > moving.near,
	)
	const before = level
		.filter((each) => each.end <= middle)
		.toSorted((one, other) => other.end - one.end)
	const after = level
		.filter((each) => each.start >= middle)
		.toSorted((one, other) => one.start - other.start)
	const [left] = before
	const [right] = after
	return {
		left,
		beyondLeft: before.find((each) => left !== undefined && each.end < left.start),
		right,
		beyondRight: after.find((each) => right !== undefined && each.start > right.end),
	}
}

/** How far the carried layer is from the nearest place with equal gaps, if one is within reach. */
const toEqual = (moving: Run, beside: ReadonlyArray<Run>, reach: number): number | undefined => {
	const size = moving.end - moving.start
	const { left, beyondLeft, right, beyondRight } = rowOf(moving, beside)
	const starts = [
		...(left !== undefined && right !== undefined && right.start - left.end > size
			? [(left.end + right.start - size) / 2]
			: []),
		...(left !== undefined && beyondLeft !== undefined
			? [left.end + (left.start - beyondLeft.end)]
			: []),
		...(right !== undefined && beyondRight !== undefined
			? [right.start - (beyondRight.start - right.end) - size]
			: []),
	]
	const [nearest] = starts
		.flatMap((start) => {
			const by = start - moving.start
			return Math.abs(by) <= reach ? [by] : []
		})
		.toSorted((one, other) => Math.abs(one) - Math.abs(other))
	return nearest
}

/** The gaps in the carried layer's row that are as wide as one beside it: none unless two match. */
const matching = (
	moving: Box,
	beside: ReadonlyArray<Box>,
	axis: Axis,
	zoom: number,
): ReadonlyArray<Measure> => {
	const own = alongAxis(moving, axis)
	const { left, beyondLeft, right, beyondRight } = rowOf(
		own,
		beside.map((each) => alongAxis(each, axis)),
	)
	const gaps = [
		[beyondLeft, left],
		[left, own],
		[own, right],
		[right, beyondRight],
	].flatMap(([one, other]) =>
		one === undefined || other === undefined || other.start - one.end < 1
			? []
			: [{ one, other, wide: other.start - one.end, beside: one === own || other === own }],
	)
	const shown = gaps.filter((gap) =>
		gaps.some(
			(each) =>
				each !== gap && (each.beside || gap.beside) && Math.abs(each.wide - gap.wide) <= SAME,
		),
	)
	return shown.map(({ one, other, wide }) => {
		// level with what the two share, or the carried layer's middle where they share nothing
		const near = Math.max(one.near, other.near)
		const far = Math.min(one.far, other.far)
		const level = near < far ? (near + far) / 2 : (own.near + own.far) / 2
		const label = String(Math.round(wide / zoom))
		return axis === "x"
			? { x1: one.end, y1: level, x2: other.start, y2: level, label }
			: { x1: level, y1: one.end, x2: level, y2: other.start, label }
	})
}

/** What a carried layer may snap to: the lines worth meeting, and the layers beside it. */
export interface Targets {
	readonly xs: ReadonlyArray<number>
	readonly ys: ReadonlyArray<number>
	readonly frame: Box
	readonly beside: ReadonlyArray<Box>
}

/**
 * Where a layer carried to `moving` snaps: to a line as `snapped` has it, or on either axis to
 * equal gaps when those are nearer, and the gaps that match once it is there.
 */
export const carriedTo = (
	moving: Box,
	targets: Targets,
	zoom: number,
	reach = SNAP_REACH,
): Snapped & { readonly gaps: ReadonlyArray<Measure> } => {
	const lines = snapped(moving, targets, targets.frame, reach)
	const across = lines.guides.filter((guide) => guide.x1 === guide.x2)
	const down = lines.guides.filter((guide) => guide.x1 !== guide.x2)
	const pick = (axis: Axis, by: number, met: Snapped["guides"]) => {
		const equal = toEqual(
			alongAxis(moving, axis),
			targets.beside.map((each) => alongAxis(each, axis)),
			reach,
		)
		// a line met is kept unless equal gaps are nearer
		return equal === undefined || (met.length > 0 && Math.abs(by) <= Math.abs(equal))
			? { by, guides: met }
			: { by: equal, guides: [] }
	}
	const x = pick("x", lines.dx, across)
	const y = pick("y", lines.dy, down)
	const there = { ...moving, x: moving.x + x.by, y: moving.y + y.by }
	return {
		dx: x.by,
		dy: y.by,
		guides: [...x.guides, ...y.guides],
		gaps: [
			...matching(there, targets.beside, "x", zoom),
			...matching(there, targets.beside, "y", zoom),
		],
	}
}
