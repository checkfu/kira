import { Schema } from "effect"
import type { Point } from "@kira/board/SketchGeometry"
import { boundsOf, isHidden, reparent } from "./Scene.ts"
import type { CanvasChange, SceneIndex } from "./Scene.ts"

// Dragging layers inside an auto-layout frame reorders them: the frame places its children itself,
// so where they land is a place in its order, not a position. `flowSlot` finds that place from the
// pointer and the line that marks it; `flowChanges` is the reorder, or nothing when the order stays.

/** Where dragged layers go in an auto-layout frame: before `before` (null: last), marked by a line. */
export const FlowSlot = /* @__PURE__ */ Schema.Struct({
	parent: Schema.String,
	before: Schema.NullOr(Schema.String),
	/** the insertion line, in world units */
	from: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
	to: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
})
export type FlowSlot = typeof FlowSlot.Type

/**
 * The slot under `point` for `ids` when they all sit in one auto-layout frame and the point is
 * inside it; null otherwise, and the move is an ordinary one.
 */
export const flowSlot = (
	index: SceneIndex,
	ids: ReadonlyArray<string>,
	point: Point,
): FlowSlot | null => {
	const parents = new Set(ids.map((id) => index.byId.get(id)?.parent ?? null))
	if (parents.size !== 1) {
		return null
	}
	const parentId = [...parents][0]
	const frame = parentId === null || parentId === undefined ? undefined : index.byId.get(parentId)
	if (frame === undefined || frame.layout === undefined) {
		return null
	}
	const outer = boundsOf(index, frame)
	if (
		point.x < outer.x ||
		point.x > outer.x + outer.w ||
		point.y < outer.y ||
		point.y > outer.y + outer.h
	) {
		return null
	}
	const row = frame.layout.direction === "row"
	const [top, right, bottom, left] = frame.layout.padding
	const gap = frame.layout.gap
	const moving = new Set(ids)
	const others = (index.children.get(frame.id) ?? [])
		.filter((s) => !moving.has(s.id) && !isHidden(index, s))
		.map((s) => ({ id: s.id, b: boundsOf(index, s) }))
	const start = (b: { readonly x: number; readonly y: number }) => (row ? b.x : b.y)
	const size = (b: { readonly w: number; readonly h: number }) => (row ? b.w : b.h)
	const at = row ? point.x : point.y
	const next = others.find((o) => start(o.b) + size(o.b) / 2 > at)
	const last = others.at(-1)
	const main =
		next !== undefined
			? start(next.b) - gap / 2
			: last !== undefined
				? start(last.b) + size(last.b) + gap / 2
				: row
					? outer.x + left
					: outer.y + top
	const cross = row
		? ([outer.y + top, outer.y + outer.h - bottom] as const)
		: ([outer.x + left, outer.x + outer.w - right] as const)
	return {
		parent: frame.id,
		before: next?.id ?? null,
		from: row ? { x: main, y: cross[0] } : { x: cross[0], y: main },
		to: row ? { x: main, y: cross[1] } : { x: cross[1], y: main },
	}
}

/** The reorder a drop into `slot` makes; empty when the layers are already there. */
export const flowChanges = (
	index: SceneIndex,
	ids: ReadonlyArray<string>,
	slot: FlowSlot,
): ReadonlyArray<CanvasChange> => {
	const order = (index.children.get(slot.parent) ?? []).map((s) => s.id)
	const moving = order.filter((id) => ids.includes(id))
	const rest = order.filter((id) => !ids.includes(id))
	const at = slot.before === null ? rest.length : rest.indexOf(slot.before)
	const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
	return next.every((id, i) => id === order[i]) ? [] : [reparent(moving, slot.parent, slot.before)]
}

/**
 * An arrow key on layers in an auto-layout frame: along the frame's direction it moves them one
 * place in the order; across it, nothing. Null when they aren't in one auto-layout frame, so the
 * arrow nudges them as usual.
 */
export const flowStep = (
	index: SceneIndex,
	ids: ReadonlyArray<string>,
	dx: number,
	dy: number,
): ReadonlyArray<CanvasChange> | null => {
	const parents = new Set(ids.map((id) => index.byId.get(id)?.parent ?? null))
	const parentId = parents.size === 1 ? [...parents][0] : null
	const frame = parentId === null || parentId === undefined ? undefined : index.byId.get(parentId)
	if (frame?.layout === undefined) {
		return null
	}
	const along = frame.layout.direction === "row" ? dx : dy
	if (along === 0) {
		return []
	}
	const order = (index.children.get(frame.id) ?? []).map((s) => s.id)
	const rest = order.filter((id) => !ids.includes(id))
	const first = order.findIndex((id) => ids.includes(id))
	// where the block starts among the others, one place on
	const at = Math.max(0, Math.min(rest.length, first + Math.sign(along)))
	return flowChanges(index, ids, {
		parent: frame.id,
		before: rest[at] ?? null,
		from: { x: 0, y: 0 },
		to: { x: 0, y: 0 },
	})
}
