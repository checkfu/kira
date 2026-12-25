import { Option, Schema } from "effect"
import { ConnectorEnd, isConnector } from "./SketchBinding.ts"
import {
	insideOf,
	keptInPlace,
	keptOnMove,
	lineMoved,
	turnedGroupOver,
	turnsTakenOff,
} from "./SketchPlace.ts"
import type { PlacePatch } from "./SketchPlace.ts"
import { keptUnder, seenUnder, turned, turnIn, turnOver, unturned } from "./SketchTurn.ts"
import type { Shape } from "./Whiteboards.ts"

// An agent reads and gives places on the board. A shape in something turned is kept as if that were
// not turned (SketchTurn), so what it reads is turned with what holds it, and what it writes is
// turned back. Where nothing is turned, both are what is kept.

/** As much of a kept shape as where it is, and where a line on it runs, is worked out from. */
const Sketched = Schema.Struct({
	id: Schema.String,
	kind: Schema.String,
	parent: Schema.optional(Schema.NullOr(Schema.String)),
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
	rotation: Schema.optional(Schema.Finite),
	from: Schema.optional(ConnectorEnd),
	to: Schema.optional(ConnectorEnd),
	route: Schema.optional(Schema.Literals(["straight", "elbow", "curved"])),
	strokeWidth: Schema.optional(Schema.Finite),
	points: Schema.optional(Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite]))),
})
type Sketched = typeof Sketched.Type
const asSketched = Schema.decodeUnknownOption(Sketched)

/** The shapes whose places can be worked out, by id. */
export const sketchedById = (all: ReadonlyArray<Shape>): ReadonlyMap<string, Sketched> =>
	new Map(all.flatMap((shape) => Option.toArray(asSketched(shape))).map((each) => [each.id, each]))

/** A line's end as a whiteboard keeps one. */
export const writtenEnd = ({ x, y, shape, fixed, mode }: ConnectorEnd): Shape => ({
	x,
	y,
	...(shape !== undefined && { shape }),
	...(fixed !== undefined && { fixed: [...fixed] }),
	...(mode !== undefined && { mode }),
})

/** A patch as a whiteboard keeps one. */
const written = ({ points, from, to, ...box }: PlacePatch): Shape => ({
	...box,
	...(from !== undefined && { from: writtenEnd(from) }),
	...(to !== undefined && { to: writtenEnd(to) }),
	...(points !== undefined && { points: points.map((at) => [...at]) }),
})

/** A kept shape with the place it is seen at. */
export const seenAtDoor = (byId: ReadonlyMap<string, Sketched>, shape: Shape): Shape => {
	const at = Option.getOrUndefined(asSketched(shape))
	const over = at === undefined ? null : turnOver({ byId }, at)
	if (at === undefined || over === null) {
		return shape
	}
	if (isConnector(at)) {
		return { ...shape, ...written(lineMoved(at, (p) => turned(over, p))) }
	}
	const { x, y, rotation } = seenUnder(over, at)
	return { ...shape, x, y, rotation: rotation ?? 0 }
}

const PLACE = ["x", "y", "w", "h", "rotation", "from", "to"]

/** What an agent's change sets on a shape, with the place it gives as the shape keeps it. */
export const keptPatch = (all: ReadonlyArray<Shape>, shape: Shape, patch: Shape): Shape => {
	const byId = sketchedById(all)
	const now = byId.get(String(shape["id"]))
	const over = now === undefined ? null : turnOver({ byId }, now)
	if (over === null || !PLACE.some((field) => field in patch)) {
		return patch
	}
	const after = Option.getOrUndefined(asSketched({ ...seenAtDoor(byId, shape), ...patch }))
	if (after === undefined) {
		return patch
	}
	if (isConnector(after)) {
		return { ...patch, ...written(lineMoved(after, (p) => unturned(over, p))) }
	}
	const { x, y, rotation } = keptUnder(over, after)
	return { ...patch, x, y, rotation: rotation ?? 0 }
}

/** New shapes placed on the board, as they are kept in what they are drawn into. */
export const drawnInto = (
	all: ReadonlyArray<Shape>,
	shapes: ReadonlyArray<Shape>,
): ReadonlyArray<Shape> => {
	const there = sketchedById(all)
	const drawn = sketchedById(shapes)
	const inside = insideOf(drawn)
	const kept = new Map(
		[...drawn.values()].flatMap((shape) => {
			// what is in a shape drawn with it goes with that one
			const over = drawn.has(shape.parent ?? "") ? null : turnIn({ byId: there }, shape.parent)
			return over === null
				? []
				: keptInPlace(shape, inside(shape.id), null, over).map(
						({ id, patch }) => [id, written(patch)] as const,
					)
		}),
	)
	return kept.size === 0
		? shapes
		: shapes.map((shape) => ({ ...shape, ...kept.get(String(shape["id"])) }))
}

/** What keeps shapes seen where they are as they go into `parent`, as an agent's change writes it. */
export const keptAtDoor = (
	all: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	parent: string | null,
): ReadonlyArray<{ readonly id: string; readonly patch: Shape }> =>
	[...keptOnMove(sketchedById(all), ids, parent)].map(([id, patch]) => ({
		id,
		patch: written(patch),
	}))

/** What takes the turn off groups with all they hold left where it is seen, as a whiteboard keeps it. */
export const takenOffAtDoor = (
	all: ReadonlyArray<Shape>,
	groups: Iterable<string>,
): ReadonlyArray<{ readonly id: string; readonly patch: Shape }> =>
	[...turnsTakenOff(sketchedById(all), groups)].map(([id, patch]) => ({
		id,
		patch: written(patch),
	}))

/**
 * A whiteboard ready for a change in these shapes: the turned groups they are in have their turn
 * taken off first, by `first`, and `all` is the shapes after that.
 */
export const levelled = (
	all: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string | null | undefined>,
): {
	readonly all: ReadonlyArray<Shape>
	readonly first: ReadonlyArray<{
		readonly _tag: "Patch"
		readonly patches: ReadonlyArray<{ readonly id: string; readonly patch: Shape }>
	}>
} => {
	const byId = sketchedById(all)
	const patches = takenOffAtDoor(all, new Set(ids.flatMap((id) => turnedGroupOver(byId, id) ?? [])))
	const places = new Map(patches.map(({ id, patch }) => [id, patch]))
	return patches.length === 0
		? { all, first: [] }
		: {
				all: all.map((shape) => ({ ...shape, ...places.get(String(shape["id"])) })),
				first: [{ _tag: "Patch", patches }],
			}
}
