// What changed between two scenes, as the changes the board takes. The canvas kit answers every
// step (a drag, a command, an undo) with a whole new scene, so the page sends the board the
// difference: shapes gone, shapes new, fields set or dropped, and each parent whose children are
// in a new order. Applied to the first scene on the board, they give the second.
import { keptOnMove, turnedGroupOver } from "@kira/board/SketchPlace"
import type { WhiteboardChange } from "@kira/board/Whiteboards"
import type { Schema } from "effect"
import { indexScene, withoutTurns } from "../ui/uicontext/components/canvas/Scene.ts"
import type { CanvasChange, CanvasCommand, Shape } from "../ui/uicontext/components/canvas/Scene.ts"

/** Anything a shape's field holds, as it goes to the board. */
type Json =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json | undefined }

/** A patch for the board: the fields it sets, and null for each it takes off the shape. */
interface Patched {
	readonly [field: string]: Json
}

/** A shape read field by field. */
interface Fields {
	readonly [field: string]: Json | undefined
}

/** A change as the board takes it: the kit's own, but a patch may drop a field by naming it null. */
type BoardChange =
	| Exclude<CanvasChange, { readonly _tag: "Patch" }>
	| Extract<WhiteboardChange, { readonly _tag: "Ungroup" | "Reorder" }>
	| {
			readonly _tag: "Patch"
			readonly patches: ReadonlyArray<{ readonly id: string; readonly patch: Patched }>
			/** the turned group these take the turn off: the board does it once, whoever asks */
			readonly whileTurned?: string
	  }

/** The fields a patch never carries: what a shape is, and where it hangs (that is a Reparent). */
const FIXED = new Set(["id", "kind", "parent"])

const parentOf = (shape: Shape) => shape.parent ?? null

const same = (a: Json | undefined, b: Json | undefined) =>
	a === b || JSON.stringify(a) === JSON.stringify(b)

/** The fields of `after` that differ from `before`, and null for each one `before` had and it hasn't. */
const patchOf = (before: Shape, after: Shape): Patched | undefined => {
	const was: Fields = before
	const now: Fields = after
	const set = Object.keys(now).flatMap((key) => {
		const value = now[key]
		return FIXED.has(key) || value === undefined || same(was[key], value)
			? []
			: [[key, value] as const]
	})
	const dropped = Object.keys(was).flatMap((key) =>
		FIXED.has(key) || was[key] === undefined || now[key] !== undefined
			? []
			: [[key, null] as const],
	)
	return set.length + dropped.length === 0 ? undefined : Object.fromEntries([...set, ...dropped])
}

/** Whether two scenes hold a shape the same: what it is, where it hangs and every field. */
export const alike = (before: Shape, after: Shape): boolean =>
	before === after ||
	(before.kind === after.kind &&
		parentOf(before) === parentOf(after) &&
		patchOf(before, after) === undefined)

const sameOrder = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
	a.length === b.length && a.every((id, at) => id === b[at])

const isTurnedGroup = (shape: Shape | undefined) =>
	shape?.kind === "group" && (shape.rotation ?? 0) !== 0

/**
 * The changes that turn `before` into `after`; none when they are the same scene. A turn taken off
 * a group goes first and by itself, so what someone else did in that group meanwhile stands: the
 * rest says only what this person changed.
 */
export const changesBetween = (
	before: ReadonlyArray<Shape>,
	after: ReadonlyArray<Shape>,
	command?: CanvasCommand,
): ReadonlyArray<BoardChange> => {
	if (before === after) {
		return []
	}
	if (!before.some(isTurnedGroup)) {
		return differences(before, after, command)
	}
	const { byId } = indexScene(before)
	const left = new Map(after.map((shape) => [shape.id, shape]))
	// what was in the group and is still here says it was taken off; a group gone with all of it was not
	const level = new Set(
		before.flatMap((shape) => {
			const group = left.has(shape.id) ? turnedGroupOver(byId, shape.id) : undefined
			return group === undefined || isTurnedGroup(left.get(group)) ? [] : [group]
		}),
	)
	let scene = before
	const first = [...level].flatMap((group): ReadonlyArray<BoardChange> => {
		const next = withoutTurns(scene, [group])
		const was = new Map(scene.map((shape) => [shape.id, shape]))
		const patches = next.flatMap((shape) => {
			const patch = patchOf(was.get(shape.id) ?? shape, shape)
			return patch === undefined ? [] : [{ id: shape.id, patch }]
		})
		scene = next
		return [{ _tag: "Patch", patches, whileTurned: group }]
	})
	return [...first, ...differences(scene, after, command)]
}

/** What the board's Ungroup does, so no stale list of siblings is sent over it. */
const released = (shapes: ReadonlyArray<Shape>, id: string): ReadonlyArray<Shape> => {
	const { byId, children } = indexScene(shapes)
	const kids = children.get(id) ?? []
	const parent = byId.get(id)?.parent ?? null
	const places = keptOnMove(
		byId,
		kids.map((child) => child.id),
		parent,
	)
	const placed = (shape: Shape) =>
		places.has(shape.id) ? { ...shape, ...places.get(shape.id) } : shape
	return shapes.flatMap((shape) =>
		shape.id === id
			? kids.map((child) => ({ ...placed(child), parent }))
			: shape.parent === id
				? []
				: [placed(shape)],
	)
}

const differences = (
	before: ReadonlyArray<Shape>,
	after: ReadonlyArray<Shape>,
	command?: CanvasCommand,
): ReadonlyArray<BoardChange> => {
	const was = new Map(before.map((shape) => [shape.id, shape]))
	const now = new Map(after.map((shape) => [shape.id, shape]))
	// a shape that changed what it is, is another shape: gone, and made again
	const gone = new Set(
		before.flatMap((shape) => (now.get(shape.id)?.kind === shape.kind ? [] : [shape.id])),
	)
	// Undoing a group also frees its children. An empty frame needs the command to tell
	// Ungroup from Delete: someone may have drawn in it while this page was offline.
	if (gone.size > 0) {
		const freed = new Set(before.flatMap((shape) => (gone.has(shape.id) ? [] : [shape.parent])))
		const groups = before.filter(
			(shape) =>
				!now.has(shape.id) &&
				(shape.kind === "frame" || shape.kind === "group") &&
				(command === "ungroup" || freed.has(shape.id)),
		)
		if (groups.length > 0) {
			const scene = groups.reduce((shapes, group) => released(shapes, group.id), before)
			return [
				...groups.map(({ id }) => ({ _tag: "Ungroup" as const, id })),
				...differences(scene, after),
			]
		}
	}
	// only the topmost of what is gone is named: the board takes what is inside with it
	const removed = [...gone].filter((id) => !gone.has(was.get(id)?.parent ?? ""))
	const fresh = after.filter((shape) => !was.has(shape.id) || gone.has(shape.id))
	const made = new Set(fresh.map((shape) => shape.id))
	/** whether a shape of the scene before sat, however deep, inside something that is gone */
	const inGone = (shape: Shape): boolean => {
		const parent = was.get(parentOf(shape) ?? "")
		return parent !== undefined && (gone.has(parent.id) || inGone(parent))
	}
	/** where a shape leaving something gone goes first: its parent to be, if the board has it */
	const rescueTo = (shape: Shape): string | null => {
		const parent = parentOf(shape)
		return parent !== null &&
			was.has(parent) &&
			!gone.has(parent) &&
			!inGone(was.get(parent) ?? shape)
			? parent
			: null
	}
	// a parent before what is inside it, each otherwise in the order it is painted
	const depth = (shape: Shape): number => {
		const parent = now.get(parentOf(shape) ?? "")
		return parent === undefined || !made.has(parent.id) ? 0 : depth(parent) + 1
	}
	const created = fresh
		.map((shape, at) => ({ shape, at, depth: depth(shape) }))
		.sort((a, b) => a.depth - b.depth || a.at - b.at)
		.map((each) => each.shape)
	const patches = after.flatMap((shape) => {
		const old = was.get(shape.id)
		const patch =
			old === undefined || old === shape || made.has(shape.id) ? undefined : patchOf(old, shape)
		return patch === undefined ? [] : [{ id: shape.id, patch }]
	})
	// What the board will have under each parent: what stayed there, in its old order,
	// then what was made there. Only arrivals need to change parents.
	const parents = [...new Set(after.map(parentOf))]
	const reordered = parents.flatMap((parent): ReadonlyArray<BoardChange> => {
		const wanted = after.flatMap((shape) => (parentOf(shape) === parent ? [shape.id] : []))
		// what was there before and is there still
		const stayed = before.flatMap((shape) =>
			!gone.has(shape.id) &&
			!inGone(shape) &&
			parentOf(shape) === parent &&
			parentOf(now.get(shape.id) ?? shape) === parent
				? [shape.id]
				: [],
		)
		const expected = [
			...stayed,
			...created.flatMap((shape) => (parentOf(shape) === parent ? [shape.id] : [])),
		]
		if (sameOrder(wanted, expected)) {
			return []
		}
		const moves: Array<BoardChange> = []
		const here = new Set(expected)
		const incoming = wanted.filter((id) => !here.has(id))
		if (incoming.length > 0) {
			moves.push({ _tag: "Reparent", ids: incoming, parent, before: null })
			if (sameOrder(wanted, [...expected, ...incoming])) {
				return moves
			}
		}
		// Leave siblings in place if they are already in order. Scan from the other
		// end for Send to back so the shape that moved, not its neighbours, is named.
		const fromTop = command === "back" || command === "backward"
		const rank = new Map((fromTop ? stayed.toReversed() : stayed).map((id, at) => [id, at]))
		const moving: Array<string> = []
		let last = -1
		for (const id of fromTop ? wanted.toReversed() : wanted) {
			const at = rank.get(id)
			if (at === undefined || at < last) {
				moving.push(id)
			} else {
				last = at
			}
		}
		moves.push({ _tag: "Reorder", parent, order: wanted, moving })
		return moves
	})
	// a shape that stays while what held it goes (a group taken apart) is moved out first: the
	// board takes off everything inside what it removes. It goes where it will be, or onto the
	// board when that is still to be made; its place in the order is told with the rest, below
	const leaving = after.filter((shape) => {
		const old = was.get(shape.id)
		return old !== undefined && !gone.has(shape.id) && inGone(old)
	})
	const moved = [...new Set(leaving.map((shape) => rescueTo(shape)))].map((parent) => ({
		_tag: "Reparent" as const,
		ids: leaving.flatMap((shape) => (rescueTo(shape) === parent ? [shape.id] : [])),
		parent,
		before: null,
	}))
	return [
		...moved,
		...(removed.length === 0 ? [] : [{ _tag: "Remove" as const, ids: removed }]),
		...(created.length === 0 ? [] : [{ _tag: "Create" as const, shapes: created }]),
		...(patches.length === 0 ? [] : [{ _tag: "Patch" as const, patches }]),
		...reordered,
	]
}

// Array.isArray does not narrow a read-only list
const isList = (value: Json): value is ReadonlyArray<Json> => Array.isArray(value)

/** What an object holds as JSON carries it: a field holding undefined is not there. */
export const fieldsCarried = (value: {
	readonly [key: string]: Json | undefined
}): { readonly [key: string]: Schema.Json } =>
	Object.fromEntries(
		Object.entries(value).flatMap(([key, each]) =>
			each === undefined ? [] : [[key, carried(each)] as const],
		),
	)

/** A value as JSON carries it. */
export const carried = (value: Json | undefined): Schema.Json =>
	value === undefined
		? null
		: isList(value)
			? value.map(carried)
			: typeof value === "object" && value !== null
				? fieldsCarried(value)
				: value

/** The changes as they go to the board. */
export const forBoard = (changes: ReadonlyArray<BoardChange>): ReadonlyArray<Schema.Json> =>
	changes.map(carried)
