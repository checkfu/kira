import type { Side } from "@kira/board/SketchElbow"
import { box, center, intersects } from "@kira/board/SketchGeometry"
import type { Box, Point } from "@kira/board/SketchGeometry"
import { boundsOf, boxKept, isConnector, isContainer, isHidden } from "./Scene.ts"
import type { SceneIndex, Shape } from "./Scene.ts"

// A flowchart made and walked with the arrow keys: where a shape joined to the one picked goes, and
// which shape is next along the lines that join them.

/** The side each arrow key names, by the key. */
interface KeySides {
	readonly [key: string]: Side
}

/** The side an arrow key names. */
export const KEY_SIDES: KeySides = {
	ArrowRight: "e",
	ArrowDown: "s",
	ArrowLeft: "w",
	ArrowUp: "n",
}
export const opposite: Readonly<Record<Side, Side>> = { e: "w", s: "n", w: "e", n: "s" }
/** The middle of each side, as a share of the shape. */
export const SIDE_MIDDLE: Readonly<Record<Side, readonly [number, number]>> = {
	e: [1, 0.5],
	s: [0.5, 1],
	w: [0, 0.5],
	n: [0.5, 0],
}

/** Whether a shape can be one step of a flowchart. */
export const isStep = (s: Shape) =>
	s.kind === "rect" || s.kind === "ellipse" || s.kind === "diamond" || s.kind === "sticky"

/** How far a new step is from the one it comes from, and from the one beside it. */
const AWAY = 100,
	BESIDE = 50

/**
 * Where `count` steps of the same size go on one side of a shape: in a row across from its middle, or,
 * where something is in the way, in the nearest places of that row that are free.
 */
export const stepsBeside = (
	index: SceneIndex,
	from: Shape,
	side: Side,
	count: number,
): ReadonlyArray<Point> => {
	const across = side === "e" || side === "w"
	const place = (n: number): Box => {
		const along =
			side === "e" || side === "s"
				? (across ? from.w : from.h) + AWAY
				: -((across ? from.w : from.h) + AWAY)
		const aside = Math.round(n * ((across ? from.h : from.w) + BESIDE))
		return box(from.x + (across ? along : aside), from.y + (across ? aside : along), from.w, from.h)
	}
	const taken = (index.children.get(from.parent ?? null) ?? [])
		.filter((s) => s.id !== from.id && !isConnector(s) && !isContainer(s) && !isHidden(index, s))
		.map((s) => boxKept(index, s))
	const free = (b: Box) => !taken.some((each) => intersects(each, b))
	const row = Array.from({ length: count }, (_, i) => place(i - (count - 1) / 2))
	if (row.every(free)) {
		return row
	}
	// in the middle, then one to each side in turn: there is always room further out
	const found: Array<Box> = []
	for (let n = 0; found.length < count; n++) {
		const b = place(n % 2 === 1 ? (n + 1) / 2 : -n / 2)
		if (free(b) || n > taken.length * 4 + count * 2) {
			found.push(b)
		}
	}
	return found
}

/** The shapes a line or an arrow joins to this one, either way. */
const joinedTo = (index: SceneIndex, id: string): ReadonlyArray<string> => {
	const found = [...index.byId.values()].flatMap((s) => {
		if (!isConnector(s) || s.from?.shape === undefined || s.to?.shape === undefined) {
			return []
		}
		return s.from.shape === id ? [s.to.shape] : s.to.shape === id ? [s.from.shape] : []
	})
	return [...new Set(found)].filter((each) => each !== id && index.byId.has(each))
}

/**
 * The shape next to this one on one side along the lines that join them: one it is joined to, or else
 * one joined to the same shape as it is, so the steps that come from one can be gone through. Undefined
 * when nothing is joined to it at all, null when nothing is that way.
 */
export const stepToward = (
	index: SceneIndex,
	id: string,
	side: Side,
): string | null | undefined => {
	const from = index.byId.get(id)
	const joined = joinedTo(index, id)
	if (from === undefined || joined.length === 0) {
		return undefined
	}
	const c = center(boundsOf(index, from))
	const nearest = (ids: ReadonlyArray<string>) => {
		const that = ids.flatMap((each) => {
			const shape = index.byId.get(each)
			if (shape === undefined || isHidden(index, shape)) {
				return []
			}
			const p = center(boundsOf(index, shape))
			const dx = p.x - c.x,
				dy = p.y - c.y
			const along = side === "e" ? dx : side === "w" ? -dx : side === "s" ? dy : -dy
			const aside = Math.abs(side === "e" || side === "w" ? dy : dx)
			return along > 0 ? [{ each, along, aside }] : []
		})
		// one straight ahead before one off to the side
		return that.toSorted((p, q) => p.along + p.aside * 2 - (q.along + q.aside * 2))[0]?.each ?? null
	}
	const straight = (each: string) => {
		const shape = index.byId.get(each)
		if (shape === undefined) {
			return false
		}
		const p = center(boundsOf(index, shape))
		return Math.abs(p.x - c.x) >= Math.abs(p.y - c.y) === (side === "e" || side === "w")
	}
	const siblings = joined
		.flatMap((each) => joinedTo(index, each))
		.filter((each) => each !== id && !joined.includes(each))
	return nearest(joined.filter(straight)) ?? nearest(siblings.filter(straight)) ?? nearest(joined)
}
