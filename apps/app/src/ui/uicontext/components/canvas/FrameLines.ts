import { containsPoint } from "@kira/board/SketchGeometry"
import { isBoard, local } from "./Hit.ts"
import {
	ancestorsOf,
	applyChanges,
	connectorEnds,
	indexScene,
	isConnector,
	isHidden,
	isLocked,
	onBoard,
	reparent,
} from "./Scene.ts"
import type { CanvasChange, SceneIndex, Shape } from "./Scene.ts"

// A frame cuts off what it holds at its edges, so a line from a shape in it to one outside would end
// there, with its arrowhead gone. On a whiteboard a line is in a frame only while both its ends are.

/** The frame an end is in: that of the shape it is on, or the top one under it. */
const frameOf = (
	index: SceneIndex,
	end: { readonly x: number; readonly y: number },
	on: string | undefined,
): string | null => {
	const shape = on === undefined ? undefined : index.byId.get(on)
	if (shape !== undefined) {
		return [shape, ...ancestorsOf(index, shape.id)].find(isBoard)?.id ?? null
	}
	return (
		(index.children.get(null) ?? []).findLast(
			(s) => isBoard(s) && !isHidden(index, s) && containsPoint(s, local(index, s, end)),
		)?.id ?? null
	)
}

const PLACE = ["x", "y", "w", "h", "from", "to", "points", "rotation"] as const

/** What a change makes, moves or puts elsewhere; a new color or width moves nothing. */
const placedBy = (change: CanvasChange): ReadonlyArray<string> => {
	switch (change._tag) {
		case "Create":
			return change.shapes.map((s) => s.id)
		case "Patch":
			return change.patches.flatMap(({ id, patch }) =>
				PLACE.some((field) => field in patch) ? [id] : [],
			)
		case "Reparent":
			return change.ids
		case "Remove":
			return []
	}
}

const placed = (changes: ReadonlyArray<CanvasChange>): ReadonlySet<string> =>
	new Set(changes.flatMap(placedBy))

/** The changes, and the lines they leave half in a frame taken out of it, or wholly in one put in it. */
export const withLinesFramed = (
	shapes: ReadonlyArray<Shape>,
	changes: ReadonlyArray<CanvasChange>,
): ReadonlyArray<CanvasChange> => {
	const moved = placed(changes)
	if (moved.size === 0) {
		return changes
	}
	const after = applyChanges(shapes, changes)
	if (!after.some(isBoard)) {
		return changes
	}
	const index = indexScene(after)
	const goes = (id: string | undefined) => {
		const shape = id === undefined ? undefined : index.byId.get(id)
		return (
			shape !== undefined && [shape, ...ancestorsOf(index, shape.id)].some((s) => moved.has(s.id))
		)
	}
	const strays = after.flatMap((line) => {
		const parent = line.parent ?? null
		const held = parent === null ? undefined : index.byId.get(parent)
		// one in a group goes where the group does
		if (!isConnector(line) || isLocked(index, line) || (held !== undefined && !isBoard(held))) {
			return []
		}
		if (!goes(line.id) && !goes(line.from?.shape) && !goes(line.to?.shape)) {
			return []
		}
		const [a = line, b = a] = onBoard(index, line, connectorEnds(index, line))
		const from = frameOf(index, a, line.from?.shape)
		const frame = from === frameOf(index, b, line.to?.shape) ? from : null
		return frame === parent ? [] : [{ id: line.id, frame }]
	})
	return strays.length === 0
		? changes
		: [...changes, ...strays.map(({ id, frame }) => reparent([id], frame))]
}
