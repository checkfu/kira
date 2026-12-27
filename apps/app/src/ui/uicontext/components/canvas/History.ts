import { Schema } from "effect"
import { edited, indexScene, Shape, withoutTurns } from "./Scene.ts"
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

/** A change that asks for nothing, such as a move of what can't move. */
const isNothing = (change: CanvasChange) => change._tag === "Patch" && change.patches.length === 0

/**
 * Applies changes and records the scene before them, unless they continue the same `group` or
 * change nothing.
 */
export const commit = (
	state: Edit,
	changes: ReadonlyArray<CanvasChange>,
	options: { readonly selection?: ReadonlyArray<string>; readonly group?: string } = {},
): Edit => {
	if (changes.every(isNothing)) {
		return options.selection === undefined ? state : { ...state, selection: options.selection }
	}
	const merge = options.group !== undefined && options.group === state.history.group
	const { was, now: shapes, level } = edited(state.shapes, changes)
	// a turn once taken off a group is off in every step back too
	const before =
		level.size === 0
			? state.history.past
			: state.history.past.map((step) => ({ ...step, shapes: withoutTurns(step.shapes, level) }))
	const past = merge
		? before
		: [...before, { shapes: was, selection: state.selection }].slice(-HISTORY_LIMIT)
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

const repairParents = (held: Map<string, Shape>, now: ReadonlyMap<string, Shape>) => {
	// A frame may be gone or now sit inside its former child. Only change
	// the nesting of shapes whose old path no longer leads to the page.
	const valid = new Map<string, boolean>()
	for (const shape of held.values()) {
		if (valid.has(shape.id)) {
			continue
		}
		const path = new Set<string>()
		let id: string | null = shape.id
		while (id !== null && !valid.has(id) && !path.has(id) && held.has(id)) {
			path.add(id)
			id = held.get(id)?.parent ?? null
		}
		const rooted = id === null || valid.get(id) === true
		for (const seen of path) {
			valid.set(seen, rooted)
		}
	}
	for (const [id, shape] of held) {
		if (!valid.get(id)) {
			const parent = now.get(id)?.parent ?? null
			held.set(id, { ...shape, parent: parent !== null && held.has(parent) ? parent : null })
		}
	}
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
	const { byId: now, children: siblings } = indexScene(theirs)
	const removed = new Set(mine.flatMap((shape) => (now.has(shape.id) ? [] : [shape.id])))
	const changed = new Map(
		theirs.flatMap((shape) => {
			const had = before.get(shape.id)
			return had !== undefined && alike(had, shape) ? [] : [[shape.id, shape] as const]
		}),
	)
	const rank = new Map(mine.map((shape, i) => [shape.id, i]))
	const moved = new Set<string>()
	for (const [parent, children] of siblings) {
		let last = -1
		for (const shape of children) {
			const at = rank.get(shape.id)
			if (at === undefined || at < last || (before.get(shape.id)?.parent ?? null) !== parent) {
				moved.add(shape.id)
			} else {
				last = at
			}
		}
	}
	if (removed.size === 0 && changed.size === 0 && moved.size === 0) {
		return history
	}
	// A child someone edited still needs its frame even in steps before the paste.
	const ancestors = new Map<string, Shape>()
	for (const shape of changed.values()) {
		let id = shape.parent
		while (id !== undefined && id !== null && !ancestors.has(id)) {
			const parent = now.get(id)
			if (parent === undefined) {
				break
			}
			ancestors.set(id, parent)
			id = parent.parent
		}
	}
	const parentsChanged =
		removed.size > 0 ||
		[...changed.values()].some(
			(shape) => (before.get(shape.id)?.parent ?? null) !== (shape.parent ?? null),
		)
	const step = (one: SceneHistory["past"][number]) => {
		const held = new Map(one.shapes.map((shape) => [shape.id, shape]))
		for (const id of removed) {
			held.delete(id)
		}
		for (const [id, shape] of ancestors) {
			if (!held.has(id)) {
				held.set(id, shape)
			}
		}
		for (const [id, shape] of changed) {
			held.set(id, shape)
		}
		if (parentsChanged) {
			repairParents(held, now)
		}
		// Place each arrival or move before its next surviving sibling. Keep the step's
		// own positions for everything else, including earlier edits to the same shapes.
		const insert = new Map<string, Array<Shape>>()
		const end: Array<Shape> = []
		if (moved.size > 0) {
			for (const [parent, children] of siblings) {
				let pending: Array<Shape> = []
				for (const { id } of children) {
					const shape = held.get(id)
					if (shape === undefined || (shape.parent ?? null) !== parent) {
						continue
					}
					if (moved.has(id)) {
						pending.push(shape)
						held.delete(id)
					} else if (pending.length > 0) {
						insert.set(id, pending)
						pending = []
					}
				}
				end.push(...pending)
			}
		}
		const shapes: Array<Shape> = []
		for (const shape of held.values()) {
			shapes.push(...(insert.get(shape.id) ?? []), shape)
		}
		shapes.push(...end)
		return { shapes, selection: one.selection.filter((id) => !removed.has(id)) }
	}
	return { ...history, past: history.past.map(step), future: history.future.map(step) }
}
