import { isConnector } from "./SketchBinding.ts"
import type { Body } from "./SketchBinding.ts"
import { center, rotatePoint, round } from "./SketchGeometry.ts"
import type { Point } from "./SketchGeometry.ts"

// Where a shape is seen. A shape's place and turn are kept as if nothing it is in were turned, and
// it is drawn inside what holds it, so each turned shape above it carries it round. This is the one
// sum of those turns: whatever asks where a shape is on the board, or puts one somewhere on it, asks
// here. However many turned shapes it is in, they come to one turn about one point, never a slant.

/** As much of a shape as where it is seen is worked out from. */
export interface Placed extends Body {
	readonly id: string
	readonly parent?: string | null | undefined
}

/** The shapes of a board by id. */
export interface Placing {
	readonly byId: ReadonlyMap<string, Placed>
}

/** A turn about the board's own corner, and then a move. */
export interface Turn {
	readonly degrees: number
	readonly x: number
	readonly y: number
}

const CORNER: Point = { x: 0, y: 0 }

/** A place inside turned shapes, where it is seen on the board. */
export const turned = (over: Turn | null, p: Point): Point => {
	if (over === null) {
		return p
	}
	const at = rotatePoint(p, CORNER, over.degrees)
	return { x: at.x + over.x, y: at.y + over.y }
}

/** A place on the board, as it is kept inside turned shapes. */
export const unturned = (over: Turn | null, p: Point): Point =>
	over === null ? p : rotatePoint({ x: p.x - over.x, y: p.y - over.y }, CORNER, -over.degrees)

/** A way across the board (so far over, so far down), as it is kept inside turned shapes. */
export const wayUnturned = (over: Turn | null, way: Point): Point =>
	over === null ? way : rotatePoint(way, CORNER, -over.degrees)

/** `inner` and then a turn by `degrees` about `middle`. */
const andTurned = (inner: Turn | null, middle: Point, degrees: number): Turn => {
	const at = rotatePoint(turned(inner, CORNER), middle, degrees)
	return { degrees: (inner?.degrees ?? 0) + degrees, x: at.x, y: at.y }
}

/** What a shape does to what it holds, inside what holds it; null when it is not turned. */
const own = (shape: Placed): number => (isConnector(shape) ? 0 : (shape.rotation ?? 0))

/** What everything above `parent`, and `parent` itself, turns a shape in it by; null when nothing does. */
export const turnIn = (index: Placing, parent: string | null | undefined): Turn | null => {
	let over: Turn | null = null
	let above = parent ?? null
	// a ring of parents ends once each has been asked
	for (let left = index.byId.size; above !== null && left > 0; left -= 1) {
		const shape = index.byId.get(above)
		if (shape === undefined) {
			break
		}
		const degrees = own(shape)
		if (degrees !== 0) {
			over = andTurned(over, center(shape), degrees)
		}
		above = shape.parent ?? null
	}
	return over
}

/** What everything a shape is in turns it by; null when nothing does. */
export const turnOver = (index: Placing, shape: Placed): Turn | null => turnIn(index, shape.parent)

/** Far finer than anything seen, and coarse enough that a turn done and undone is no turn. */
const FINE = 6

/** An angle between -180 and 180. */
const angle = (degrees: number) => round(((((degrees + 180) % 360) + 360) % 360) - 180, FINE)

const about = <S extends Body>(shape: S, middle: Point, degrees: number): S => ({
	...shape,
	x: round(middle.x - shape.w / 2, FINE),
	y: round(middle.y - shape.h / 2, FINE),
	rotation: angle(degrees),
})

/** A shape with the box and the turn it is seen with. Not for a line, which is placed by its points. */
export const seenUnder = <S extends Body>(over: Turn | null, shape: S): S =>
	over === null
		? shape
		: about(shape, turned(over, center(shape)), (shape.rotation ?? 0) + over.degrees)

/** A shape seen so, with the box and the turn it is kept with inside turned shapes. */
export const keptUnder = <S extends Body>(over: Turn | null, seen: S): S =>
	over === null
		? seen
		: about(seen, unturned(over, center(seen)), (seen.rotation ?? 0) - over.degrees)

/** A shape with the box and the turn it is seen with. */
export const seen = <S extends Placed>(index: Placing, shape: S): S =>
	seenUnder(turnOver(index, shape), shape)

/** Other shapes as they are seen from beside `shape`, in what `shape` is in: where a line on them goes. */
export const beside = (index: Placing, shape: Placed) => {
	const home = shape.parent ?? null
	const over = turnOver(index, shape)
	return <S extends Placed>(other: S): S =>
		(other.parent ?? null) === home ? other : keptUnder(over, seen(index, other))
}
