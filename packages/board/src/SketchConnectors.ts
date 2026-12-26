import { facing, gapFor, isConnector, placeOf, wayOut } from "./SketchBinding.ts"
import type { ConnectorEnd } from "./SketchBinding.ts"
import { elbowWay, sideOf, sideToward, turnsBetween } from "./SketchElbow.ts"
import type { ElbowEnd } from "./SketchElbow.ts"
import { box, center, rotatedBounds } from "./SketchGeometry.ts"
import type { Box, Point } from "./SketchGeometry.ts"
import { beside, seen, seenUnder, turnOver } from "./SketchTurn.ts"
import type { Placed } from "./SketchTurn.ts"

// Where a whiteboard's lines and arrows run: each end follows the shape it is on, facing the other
// end or kept at its place there, and an elbow goes round what stands in its way. The page draws
// from these, and the door reads them, so an agent is told the ends the page draws.

/** As much of a shape as where a line runs is worked out from. */
export interface Shape extends Placed {
	readonly from?: ConnectorEnd | undefined
	readonly to?: ConnectorEnd | undefined
	readonly route?: "straight" | "elbow" | "curved" | undefined
	readonly strokeWidth?: number | undefined
	/** the places a line passes between its ends, from its x and y */
	readonly points?: ReadonlyArray<readonly [number, number]> | undefined
}

/** The shapes of a board by id, as where a line runs looks them up. */
export interface SceneIndex {
	readonly byId: ReadonlyMap<string, Shape>
}

export { isConnector }

/** The points a connector passes between its ends, in world units: its `points`, which are relative to its x and y. */
export const connectorVia = (shape: Shape): ReadonlyArray<Point> | undefined =>
	isConnector(shape) && shape.points !== undefined && shape.points.length > 0
		? shape.points.map(([px, py]) => ({ x: shape.x + px, y: shape.y + py }))
		: undefined

/**
 * A connector as it goes: where its two ends are, following the shapes they are on, and the places
 * between them. Inside something turned it is said as the line itself is kept, before that turn:
 * `turnOver` the line gives where it is seen.
 */
export interface ConnectorRoute {
	readonly a: Point
	readonly b: Point
	readonly via: ReadonlyArray<Point> | undefined
}

/** One end of an elbow, as `elbowWay` takes it. */
const elbowEnd = (
	end: ConnectorEnd,
	shape: Shape | undefined,
	place: Point | undefined,
	gap: number,
): ElbowEnd => {
	if (shape === undefined) {
		return { body: box(end.x, end.y, 0, 0), meet: () => ({ x: end.x, y: end.y }) }
	}
	const body = rotatedBounds(box(shape.x, shape.y, shape.w, shape.h), shape.rotation ?? 0)
	const c = center(body),
		far = body.w + body.h + 1000
	if (place !== undefined) {
		return {
			body,
			meet: () => place,
			...(end.fixed !== undefined &&
				end.mode !== "inside" && { side: sideOf(wayOut(shape, end.fixed)) }),
		}
	}
	return {
		body,
		meet: (side, most) =>
			facing(
				shape,
				{
					x: c.x + (side === "e" ? far : side === "w" ? -far : 0),
					y: c.y + (side === "s" ? far : side === "n" ? -far : 0),
				},
				Math.min(gap, most),
			),
	}
}

/** A board's shapes that are not lines, and how far each reaches: left, right, top, bottom. */
interface Reaches {
	readonly shapes: ReadonlyArray<Shape>
	readonly sides: Float64Array
}

/**
 * Each index's reaches, made once: every elbow asks what is near it at each step of a drag, and
 * walking the whole board for each made a board with many of them slow. An index is never changed
 * in place, so they hold for as long as it does.
 */
const reaches = new WeakMap<SceneIndex, Reaches>()

const reachesOf = (index: SceneIndex): Reaches => {
	const made = reaches.get(index)
	if (made !== undefined) {
		return made
	}
	const shapes = [...index.byId.values()].filter((each) => !isConnector(each))
	const sides = new Float64Array(shapes.length * 4)
	shapes.forEach((each, i) => {
		const { x, y, w, h } = seen(index, each)
		// however it is turned, it reaches no further from its middle than this
		const reach = (Math.abs(w) + Math.abs(h)) / 2 + 1
		sides.set([x + w / 2 - reach, x + w / 2 + reach, y + h / 2 - reach, y + h / 2 + reach], i * 4)
	})
	const all = { shapes, sides }
	reaches.set(index, all)
	return all
}

/**
 * The boxes of the other shapes an elbow between two may have to go round: each that may reach into
 * where it runs, is not a line and is not one of the two it joins, as the line has it.
 */
const shapesInTheWay = (
	index: SceneIndex,
	line: Shape,
	joined: ReadonlyArray<string | undefined>,
	near: (each: Shape) => Shape,
	within: Box,
): ReadonlyArray<Box> => {
	const { shapes, sides } = reachesOf(index)
	const over = turnOver(index, line)
	// the reaches are the board's: where the line runs, as it is seen
	const at = over === null ? within : seenUnder(over, { id: line.id, kind: "rect", ...within })
	const { x, y, w, h } = rotatedBounds(box(at.x, at.y, at.w, at.h), over?.degrees ?? 0)
	const found: Array<Box> = []
	for (let i = 0, k = 0; i < shapes.length; i += 1, k += 4) {
		if (
			(sides[k] ?? 0) < x + w &&
			(sides[k + 1] ?? 0) > x &&
			(sides[k + 2] ?? 0) < y + h &&
			(sides[k + 3] ?? 0) > y
		) {
			const each = shapes[i]
			if (each !== undefined && !joined.includes(each.id)) {
				found.push(boxOf(near(each)))
			}
		}
	}
	return found
}

/** The upright box round a shape. */
const boxOf = ({ x, y, w, h, rotation }: Shape): Box =>
	rotatedBounds(box(x, y, w, h), rotation ?? 0)

export const connectorRoute = (index: SceneIndex, shape: Shape): ConnectorRoute => {
	const from = shape.from ?? { x: shape.x, y: shape.y }
	const to = shape.to ?? { x: shape.x + shape.w, y: shape.y + shape.h }
	const near = beside(index, shape)
	const shapeOf = (end: ConnectorEnd) => {
		const on = end.shape === undefined ? undefined : index.byId.get(end.shape)
		return on === undefined ? undefined : near(on)
	}
	const fromShape = shapeOf(from)
	const toShape = shapeOf(to)
	const gap = gapFor(shape.strokeWidth)
	// an end with a place on its shape is there, whichever way the line goes; the other faces it
	const fromPlace =
		fromShape !== undefined && from.fixed !== undefined
			? placeOf(fromShape, from.fixed, from.mode, gap)
			: undefined
	const toPlace =
		toShape !== undefined && to.fixed !== undefined
			? placeOf(toShape, to.fixed, to.mode, gap)
			: undefined
	const via = connectorVia(shape)
	if (
		shape.route === "elbow" &&
		via === undefined &&
		(fromShape !== undefined || toShape !== undefined)
	) {
		const way = elbowWay(
			elbowEnd(from, fromShape, fromPlace, gap),
			elbowEnd(to, toShape, toPlace, gap),
			(within) => shapesInTheWay(index, shape, [from.shape, to.shape], near, within),
		)
		return {
			a: way[0] ?? from,
			b: way.at(-1) ?? to,
			via: way.length > 2 ? way.slice(1, -1) : undefined,
		}
	}
	// an end faces where the line goes next: its first turn, or the other end
	const meets = (
		end: ConnectorEnd,
		on: Shape | undefined,
		place: Point | undefined,
		toward: Point,
		turns: ReadonlyArray<Point>,
	): Point => {
		if (place !== undefined) {
			return place
		}
		if (on === undefined) {
			return { x: end.x, y: end.y }
		}
		if (shape.route !== "elbow") {
			return facing(on, toward, gap)
		}
		// an elbow given its own turns leaves and enters at the middle of a side, so its corners land square
		const side =
			sideToward(on, turns) ??
			sideOf({ x: toward.x - (on.x + on.w / 2), y: toward.y - (on.y + on.h / 2) })
		return elbowEnd(end, on, undefined, gap).meet(side, Infinity)
	}
	const middle = (end: Point, on: Shape | undefined, place: Point | undefined) =>
		place ?? (on === undefined ? end : center(on))
	const turns = via ?? []
	const a = meets(from, fromShape, fromPlace, turns[0] ?? middle(to, toShape, toPlace), turns)
	const b = meets(
		to,
		toShape,
		toPlace,
		turns.at(-1) ?? middle(from, fromShape, fromPlace),
		turns.toReversed(),
	)
	// an elbow's own turns reach to wherever its ends are now
	return { a, b, via: shape.route === "elbow" && via !== undefined ? turnsBetween(a, via, b) : via }
}

/** A connector's two ends, following the shapes it's attached to. */
export const connectorEnds = (index: SceneIndex, shape: Shape): readonly [Point, Point] => {
	const { a, b } = connectorRoute(index, shape)
	return [a, b]
}
