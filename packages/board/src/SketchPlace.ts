import { connectorVia, isConnector } from "./SketchConnectors.ts"
import type { Shape } from "./SketchConnectors.ts"
import type { ConnectorEnd } from "./SketchBinding.ts"
import { boxFromPoints, union } from "./SketchGeometry.ts"
import type { Point } from "./SketchGeometry.ts"
import { keptUnder, seenUnder, turned, turnIn, turnOver, unturned } from "./SketchTurn.ts"
import type { Turn } from "./SketchTurn.ts"

// Putting a shape somewhere else with all it holds: by a move, or as the turn of what it is in
// changes. Written as patches, for the page and for an agent's change alike.

/** The fields that say where a shape is. */
export interface PlacePatch {
	readonly x: number
	readonly y: number
	readonly w?: number
	readonly h?: number
	readonly rotation?: number
	readonly points?: ReadonlyArray<readonly [number, number]>
	readonly from?: ConnectorEnd
	readonly to?: ConnectorEnd
}

/** The fields of a line from `from` to `to` by way of `via`: its ends, its box and the points between. */
export const placeLine = <End extends Point>(
	from: End,
	to: End,
	via: ReadonlyArray<Point> = [],
) => {
	const b = union([from, ...via, to].map((p) => boxFromPoints(p, p))) ?? { x: 0, y: 0, w: 0, h: 0 }
	return { from, to, ...b, points: via.map((p) => [p.x - b.x, p.y - b.y] as const) }
}

/** A shape moved by `dx` and `dy`. A line's end on a shape stays there, unless that shape is `moving` too. */
export const movedBy = (
	shape: Shape,
	dx: number,
	dy: number,
	moving: ReadonlySet<string>,
): PlacePatch => {
	const end = (p: ConnectorEnd) =>
		p.shape !== undefined && !moving.has(p.shape) ? p : { ...p, x: p.x + dx, y: p.y + dy }
	return {
		x: shape.x + dx,
		y: shape.y + dy,
		...(isConnector(shape) && shape.from !== undefined && { from: end(shape.from) }),
		...(isConnector(shape) && shape.to !== undefined && { to: end(shape.to) }),
	}
}

/** A line with each of its points, its ends too, put where `at` says. */
export const lineMoved = (line: Shape, at: (p: Point) => Point): PlacePatch => {
	const from = line.from ?? { x: line.x, y: line.y }
	const to = line.to ?? { x: line.x + line.w, y: line.y + line.h }
	const { points, ...placed } = placeLine<ConnectorEnd>(
		{ ...from, ...at(from) },
		{ ...to, ...at(to) },
		(connectorVia(line) ?? []).map(at),
	)
	return { ...placed, ...(points.length > 0 && { points }) }
}

const sameTurn = (a: Turn | null, b: Turn | null) =>
	a === b || (a !== null && b !== null && a.degrees === b.degrees && a.x === b.x && a.y === b.y)

/**
 * What keeps a shape, and all it holds, seen where it is when what turned it by `was` turns it by
 * `over`: a group taken apart, a shape taken out of a turned frame. Nothing when they are the same.
 */
export const keptInPlace = (
	shape: Shape,
	inside: ReadonlyArray<Shape>,
	was: Turn | null,
	over: Turn | null,
): ReadonlyArray<{ readonly id: string; readonly patch: PlacePatch }> => {
	if (sameTurn(was, over)) {
		return []
	}
	if (isConnector(shape)) {
		return [{ id: shape.id, patch: lineMoved(shape, (p) => unturned(over, turned(was, p))) }]
	}
	const { x, y, rotation = 0 } = keptUnder(over, seenUnder(was, shape))
	const moving = new Set([shape.id, ...inside.map((each) => each.id)])
	return [
		{ id: shape.id, patch: { x, y, rotation } },
		// what it holds is kept as if it were not turned: it only goes with it
		...inside.map((each) => ({
			id: each.id,
			patch: movedBy(each, x - shape.x, y - shape.y, moving),
		})),
	]
}

/** All that is inside a shape, however deep, of the shapes as they are now. */
export const insideOf = <S extends Shape>(byId: ReadonlyMap<string, S>) => {
	const kids = new Map<string, Array<S>>()
	for (const each of byId.values()) {
		if (typeof each.parent === "string") {
			const beside = kids.get(each.parent)
			if (beside === undefined) {
				kids.set(each.parent, [each])
			} else {
				beside.push(each)
			}
		}
	}
	return (id: string): ReadonlyArray<S> => {
		const found = new Set<S>()
		const look = (parent: string) => {
			for (const each of kids.get(parent) ?? []) {
				if (each.id !== id && !found.has(each)) {
					found.add(each)
					look(each.id)
				}
			}
		}
		look(id)
		return [...found]
	}
}

/**
 * What keeps shapes seen where they are as they go into `parent`, by id. They go one at a time, as
 * one may be inside another that goes too: it leaves that one, and is not carried by it.
 */
export const keptOnMove = (
	shapes: ReadonlyMap<string, Shape>,
	ids: ReadonlyArray<string>,
	parent: string | null,
): ReadonlyMap<string, PlacePatch> => {
	const patched = new Map<string, PlacePatch>()
	const over = turnIn({ byId: shapes }, parent)
	const still = ids.every((id) => {
		const shape = shapes.get(id)
		return shape === undefined || sameTurn(turnOver({ byId: shapes }, shape), over)
	})
	if (still) {
		return patched
	}
	const byId = new Map(shapes)
	for (const id of ids) {
		const shape = byId.get(id)
		if (shape === undefined) {
			continue
		}
		for (const each of keptInPlace(shape, insideOf(byId)(id), turnOver({ byId }, shape), over)) {
			const old = byId.get(each.id)
			if (old !== undefined) {
				byId.set(each.id, { ...old, ...each.patch })
				patched.set(each.id, { ...patched.get(each.id), ...each.patch })
			}
		}
		byId.set(id, { ...(byId.get(id) ?? shape), parent })
	}
	return patched
}

const isTurnedGroup = (shape: Shape) => shape.kind === "group" && (shape.rotation ?? 0) !== 0

/** The outermost turned group a shape is in, or is. */
export const turnedGroupOver = (
	byId: ReadonlyMap<string, Shape>,
	id: string | null | undefined,
): string | undefined => {
	let found: string | undefined
	let at = id ?? null
	for (let left = byId.size; at !== null && left > 0; left -= 1) {
		const shape = byId.get(at)
		if (shape === undefined) {
			break
		}
		found = isTurnedGroup(shape) ? shape.id : found
		at = shape.parent ?? null
	}
	return found
}

/**
 * What takes the turn off groups and leaves all they hold seen where it is, by id: a group keeps no
 * turn of its own, as its box is fitted to what it holds and a turn about that box's middle would
 * move with it. The groups inside them are taken too, once each. The same shapes give the same
 * places, whoever asks.
 */
export const turnsTakenOff = (
	shapes: ReadonlyMap<string, Shape>,
	groups: Iterable<string>,
): ReadonlyMap<string, PlacePatch> => {
	const byId = new Map(shapes)
	const patched = new Map<string, PlacePatch>()
	const put = (id: string, patch: PlacePatch) => {
		const old = byId.get(id)
		if (old !== undefined) {
			byId.set(id, { ...old, ...patch })
			patched.set(id, { ...patched.get(id), ...patch })
		}
	}
	const inside = insideOf(shapes)
	const now = (id: string) => inside(id).flatMap((each) => byId.get(each.id) ?? [])
	const take = (id: string) => {
		const group = byId.get(id)
		if (group === undefined || !isTurnedGroup(group)) {
			return
		}
		const was = turnIn({ byId }, id)
		const over = turnOver({ byId }, group)
		for (const kid of now(id).filter((each) => each.parent === id)) {
			for (const each of keptInPlace(kid, now(kid.id), was, over)) {
				put(each.id, each.patch)
			}
		}
		put(id, { x: group.x, y: group.y, rotation: 0 })
	}
	for (const id of groups) {
		// from the outside in: what an outer one lets go of turns the ones it holds
		for (const each of [id, ...inside(id).map((shape) => shape.id)]) {
			take(each)
		}
	}
	return patched
}
