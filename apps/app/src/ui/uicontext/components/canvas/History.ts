import { Schema } from "effect"
import { applyChanges, Shape } from "./Scene.ts"
import type { CanvasChange } from "./Scene.ts"

// Undo and redo for a scene, as plain data an app keeps in its Model. Each entry is a whole scene
// and the selection that went with it: scenes share every unchanged shape object, so snapshots are
// cheap, and an undo can never disagree with what was drawn. Edits that come in a burst under one
// `group` key (nudging with the arrow keys, typing in a field) merge into one step.

export const SceneHistory = /* @__PURE__ */ Schema.Struct({
	past: Schema.Array(
		Schema.Struct({ shapes: Schema.Array(Shape), selection: Schema.Array(Schema.String) }),
	),
	future: Schema.Array(
		Schema.Struct({ shapes: Schema.Array(Shape), selection: Schema.Array(Schema.String) }),
	),
	/** the key of the burst the last step belongs to */
	group: Schema.NullOr(Schema.String),
})
export type SceneHistory = typeof SceneHistory.Type

export const emptyHistory: SceneHistory = { past: [], future: [], group: null }

/** How many steps back undo goes. */
export const HISTORY_LIMIT = 200

export interface Edit {
	readonly shapes: ReadonlyArray<Shape>
	readonly selection: ReadonlyArray<string>
	readonly history: SceneHistory
}

/** Whether two values hold the same data: a change that rebuilds a shape with the same fields changes nothing. */
const sameData = (a: unknown, b: unknown): boolean => {
	if (a === b) {
		return true
	}
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
		return false
	}
	if (Array.isArray(a) !== Array.isArray(b)) {
		return false
	}
	const keys = (o: object) =>
		Object.entries(o)
			.filter(([, v]) => v !== undefined)
			.map(([k]) => k)
	const ka = keys(a)
	return (
		ka.length === keys(b).length &&
		ka.every((k) => sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
	)
}

const sameShapes = (a: ReadonlyArray<Shape>, b: ReadonlyArray<Shape>) =>
	a === b || (a.length === b.length && a.every((shape, i) => sameData(shape, b[i])))

/** Applies changes and records the scene before them, unless they continue the same `group`. */
export const commit = (
	state: Edit,
	changes: ReadonlyArray<CanvasChange>,
	options: { readonly selection?: ReadonlyArray<string>; readonly group?: string } = {},
): Edit => {
	if (changes.length === 0) {
		return options.selection === undefined ? state : { ...state, selection: options.selection }
	}
	const shapes = applyChanges(state.shapes, changes)
	if (sameShapes(shapes, state.shapes)) {
		return options.selection === undefined ? state : { ...state, selection: options.selection }
	}
	const merge = options.group !== undefined && options.group === state.history.group
	const past = merge
		? state.history.past
		: [...state.history.past, { shapes: state.shapes, selection: state.selection }].slice(
				-HISTORY_LIMIT,
			)
	const ids = new Set(shapes.map((s) => s.id))
	const selection = (options.selection ?? state.selection).filter((id) => ids.has(id))
	return { shapes, selection, history: { past, future: [], group: options.group ?? null } }
}

export const canUndo = (history: SceneHistory) => history.past.length > 0
export const canRedo = (history: SceneHistory) => history.future.length > 0

export const undo = (state: Edit): Edit => {
	const last = state.history.past.at(-1)
	if (last === undefined) {
		return state
	}
	return {
		shapes: last.shapes,
		selection: last.selection,
		history: {
			past: state.history.past.slice(0, -1),
			future: [{ shapes: state.shapes, selection: state.selection }, ...state.history.future],
			group: null,
		},
	}
}

export const redo = (state: Edit): Edit => {
	const next = state.history.future[0]
	if (next === undefined) {
		return state
	}
	return {
		shapes: next.shapes,
		selection: next.selection,
		history: {
			past: [...state.history.past, { shapes: state.shapes, selection: state.selection }],
			future: state.history.future.slice(1),
			group: null,
		},
	}
}

/**
 * Pictures the app stored: each layer drawn from a local preview (`uploading`) takes the address it
 * was stored at, in the scene and in every undo and redo step, so going back never shows a preview
 * that's gone. It isn't a step of its own. `stored` maps each preview to its address.
 */
export const storeImages = <S extends Edit>(state: S, stored: ReadonlyMap<string, string>): S => {
	if (stored.size === 0) {
		return state
	}
	const swap = (shapes: ReadonlyArray<Shape>) => storedShapes(shapes, stored)
	const steps = (list: SceneHistory["past"]) =>
		list.map((step) => {
			const shapes = swap(step.shapes)
			return shapes === step.shapes ? step : { ...step, shapes }
		})
	return {
		...state,
		shapes: swap(state.shapes),
		history: {
			...state.history,
			past: steps(state.history.past),
			future: steps(state.history.future),
		},
	}
}

/** `storeImages` for a scene without its history: a page that isn't open. The same array when nothing changed. */
export const storedShapes = (
	shapes: ReadonlyArray<Shape>,
	stored: ReadonlyMap<string, string>,
): ReadonlyArray<Shape> => {
	let changed = false
	const next = shapes.map((s) => {
		const src = s.uploading === true && s.src !== undefined ? stored.get(s.src) : undefined
		if (src === undefined) {
			return s
		}
		changed = true
		const { uploading: _, ...rest } = s
		return { ...rest, src }
	})
	return changed ? next : shapes
}

/**
 * Someone else's changes, from the scene this person had (`mine`) to the one the board now holds
 * (`theirs`), carried into every undo and redo step, so going back or on never takes the other's
 * work away. A shape they made or changed is theirs in each step; one they removed is gone from
 * each. A shape both changed takes theirs: the person's own change to it leaves that step.
 * `alike` says whether two shapes are the same one, as the app compares them: a scene read back
 * from where it is kept need not be the same object, nor hold its fields in the same way.
 */
export const carriedOver = (
	history: SceneHistory,
	mine: ReadonlyArray<Shape>,
	theirs: ReadonlyArray<Shape>,
	alike: (one: Shape, other: Shape) => boolean,
): SceneHistory => {
	const before = new Map(mine.map((shape) => [shape.id, shape]))
	const now = new Set(theirs.map((shape) => shape.id))
	const removed = new Set(mine.flatMap((shape) => (now.has(shape.id) ? [] : [shape.id])))
	const changed = new Map(
		theirs.flatMap((shape) => {
			const had = before.get(shape.id)
			return had !== undefined && alike(had, shape) ? [] : [[shape.id, shape] as const]
		}),
	)
	if (removed.size === 0 && changed.size === 0) {
		return history
	}
	const step = (one: SceneHistory["past"][number]) => {
		const held = new Set(one.shapes.map((shape) => shape.id))
		const shapes = [
			...one.shapes.flatMap((shape) =>
				removed.has(shape.id) ? [] : [changed.get(shape.id) ?? shape],
			),
			...[...changed.values()].filter((shape) => !held.has(shape.id)),
		]
		return { shapes, selection: one.selection.filter((id) => !removed.has(id)) }
	}
	return { ...history, past: history.past.map(step), future: history.future.map(step) }
}
