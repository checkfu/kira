import { Schema } from "effect"
import { Hold } from "@kira/board/SketchBinding"
import { corners, runFreed, runMoved } from "@kira/board/SketchElbow"
import { nearSegment } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { turned, turnOver, unturned } from "@kira/board/SketchTurn"
import { lineKept } from "./Hit.ts"
import { halfway, isLoop, lineThrough, placeLine } from "./Line.ts"
import { connectorEnds, connectorVia, isConnector, onBoard, patch } from "./Scene.ts"
import type { CanvasChange, SceneIndex, Shape } from "./Scene.ts"

// A line's points, changed after it is drawn: moved, added in the middle of a run, and taken away.
// The points are counted from the start: the first and the last are the ends, which may be on a
// shape, and one that goes all the way round has its start once. Each change gives the whole line
// back, in one patch. What is shown of a line, and where the pointer is, are places on the board; the
// line is kept as if what it is in were not turned, so the two are turned into each other here.

type End = NonNullable<Shape["from"]>
const P = /* @__PURE__ */ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

/** What the pointer has hold of in a line: points that move, or a new one between two. */
export const LineDrag = /* @__PURE__ */ Schema.Struct({
	what: Schema.Union([
		/** these points, the one pressed first */
		Schema.TaggedStruct("Points", { at: Schema.Array(Schema.Finite) }),
		/** a new point in the run that starts at this one */
		Schema.TaggedStruct("Between", { run: Schema.Finite }),
		/** a run of an elbow, moved across */
		Schema.TaggedStruct("Run", { run: Schema.Finite }),
	]),
	start: P,
	current: P,
	/** the hold an end on the move would have on a shape */
	onto: Schema.NullOr(Hold),
	moved: Schema.Boolean,
})
export type LineDrag = typeof LineDrag.Type

/** Whether a line's points can be changed: an elbow finds its own way between its two ends. */
export const hasPoints = (s: Shape) => isConnector(s) && s.route !== "elbow"

/** Whether a line is an elbow: its runs are moved, and it has no points to open. */
export const hasRuns = (s: Shape) => isConnector(s) && s.route === "elbow"

/** An elbow's way as it is kept: its two ends and the corners between. */
const elbowCorners = (index: SceneIndex, s: Shape): ReadonlyArray<Point> =>
	corners(lineKept(index, s))

/**
 * Each run of an elbow: how long it is, and where it is taken hold of. That is its
 * middle, or nearer its start where the line's words are on the middle.
 */
export const elbowHandles = (index: SceneIndex, s: Shape) => {
	const way = elbowCorners(index, s)
	const words = (s.text ?? "") === "" ? null : halfway(way)
	const over = turnOver(index, s)
	return way.slice(1).map((q, run) => {
		const p = way[run] ?? q
		const on = (t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
		const middle = on(0.5)
		const taken = words !== null && Math.hypot(words.x - middle.x, words.y - middle.y) < 12
		return {
			run,
			length: Math.hypot(q.x - p.x, q.y - p.y),
			hold: turned(over, taken ? on(0.2) : middle),
		}
	})
}

/** An elbow with these corners of its own; none, and it finds its way by itself. */
const bent = (s: Shape, via: ReadonlyArray<Point>): CanvasChange => {
	const [from = { x: s.x, y: s.y }] = kept(s)
	const to = s.to ?? { x: s.x + s.w, y: s.y + s.h }
	return patch([{ id: s.id, patch: placeLine(from, to, via) }])
}

/** An elbow with a run let go, which finds its own place again; null where it has none of its own. */
export const letGo = (index: SceneIndex, s: Shape, run: number): CanvasChange | null =>
	hasRuns(s) && connectorVia(s) !== undefined
		? bent(
				s,
				runFreed(elbowCorners(index, s), run, elbowCorners(index, { ...s, points: undefined })),
			)
		: null

/** Every point of a line, in world units, its ends as they are kept. */
const kept = (s: Shape): ReadonlyArray<End> => {
	const from = s.from ?? { x: s.x, y: s.y },
		to = s.to ?? { x: s.x + s.w, y: s.y + s.h }
	const via = connectorVia(s) ?? []
	return isLoop(s) ? [from, ...via] : [from, ...via, to]
}

/** The change that gives a line these points. A ring stays one while it has three. */
const given = (s: Shape, points: ReadonlyArray<End>): CanvasChange => {
	const [first] = points
	if (first === undefined) {
		return patch([])
	}
	const ring = isLoop(s) && points.length >= 3
	return patch([
		{
			id: s.id,
			patch: ring
				? placeLine(first, first, points.slice(1))
				: placeLine(first, points.at(-1) ?? first, points.slice(1, -1)),
		},
	])
}

/** Where a line's points show: an end on a shape is at the shape's side. */
export const pointsShown = (index: SceneIndex, s: Shape): ReadonlyArray<Point> => {
	const [a, b] = connectorEnds(index, s)
	const via = connectorVia(s) ?? []
	return onBoard(index, s, isLoop(s) ? [a, ...via] : [a, ...via, b])
}

/** Each run of a line from one of its points to the next: the places on the board it passes. */
const runs = (index: SceneIndex, s: Shape): ReadonlyArray<ReadonlyArray<Point>> => {
	const [a, b] = connectorEnds(index, s)
	const via = connectorVia(s) ?? []
	const line = onBoard(index, s, lineThrough(a, via, b, s.route))
	const steps = (line.length - 1) / (via.length + 1)
	return Array.from({ length: via.length + 1 }, (_, i) =>
		line.slice(i * steps, (i + 1) * steps + 1),
	)
}

/** The middle of each run: where a new point is pulled out. */
export const middles = (index: SceneIndex, s: Shape): ReadonlyArray<Point> =>
	runs(index, s).map(halfway)

/** The run that passes within `reach` of a point; null when none does. */
export const runAt = (index: SceneIndex, s: Shape, p: Point, reach: number): number | null => {
	const at = runs(index, s).findIndex((run) =>
		run.some((q, i) => i > 0 && nearSegment(p, run[i - 1] ?? q, q, reach)),
	)
	return at < 0 ? null : at
}

/** The end these points are, when they are one end alone: an end on its own can be put on a shape. */
export const endHeld = (s: Shape, at: ReadonlyArray<number>): "from" | "to" | null =>
	at.length !== 1 || isLoop(s)
		? null
		: at[0] === 0
			? "from"
			: at[0] === kept(s).length - 1
				? "to"
				: null

/** A line as a drag has it. Points moved together leave an end that is on a shape where it is. */
export const dragged = (index: SceneIndex, s: Shape, drag: LineDrag): CanvasChange => {
	const points = kept(s)
	const { what } = drag
	const over = turnOver(index, s)
	const start = unturned(over, drag.start),
		current = unturned(over, drag.current)
	if (what._tag === "Run") {
		const way = elbowCorners(index, s)
		const p = way[what.run]
		return p === undefined
			? patch([])
			: bent(
					s,
					runMoved(way, what.run, {
						x: Math.round(p.x + current.x - start.x),
						y: Math.round(p.y + current.y - start.y),
					}),
				)
	}
	if (what._tag === "Between") {
		return given(s, [...points.slice(0, what.run + 1), current, ...points.slice(what.run + 1)])
	}
	const alone = endHeld(s, what.at) !== null
	return given(
		s,
		points.map((p, i) =>
			!what.at.includes(i)
				? p
				: alone
					? { ...current, ...drag.onto }
					: p.shape !== undefined
						? p
						: { x: p.x + current.x - start.x, y: p.y + current.y - start.y },
		),
	)
}

/** A line without these points; null when it would have fewer than two. */
export const without = (s: Shape, at: ReadonlyArray<number>): CanvasChange | null => {
	const left = kept(s).filter((_, i) => !at.includes(i))
	return left.length < 2 || at.length === 0 ? null : given(s, left)
}
