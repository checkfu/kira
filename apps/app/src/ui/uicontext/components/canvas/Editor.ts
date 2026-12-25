import { Schema } from "effect"
import { commit, emptyHistory, redo, SceneHistory, undo } from "./History.ts"
import type { Edit } from "./History.ts"
import { box, union } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { keptInPlace } from "@kira/board/SketchPlace"
import { turnIn, turnOver } from "@kira/board/SketchTurn"
import { centeredOn } from "./Svg.ts"
import {
	ancestorsOf,
	CanvasCommand,
	create,
	boundsOf,
	descendantsOf,
	indexScene,
	isContainer,
	reparent,
	runCommand,
	Shape,
	shapesOf,
	topmost,
} from "./Scene.ts"
import type { CanvasChange } from "./Scene.ts"
import type { CanvasViewportEvents } from "./Viewport.core.ts"

// The state an app keeps for one canvas, and how it answers the viewport's requests. It's the
// smallest correct owner: apps with a server send the changes there first and commit when they're
// accepted; everything else is the same.
//
//   model: { canvas: CanvasState }
//   CanvasViewport(h, { props: { shapes: model.canvas.shapes, selection: model.canvas.selection, tool: model.canvas.tool, … },
//     onEmit: (event) => Msg.RequestedCanvas({ event }) })
//   RequestedCanvas: ($, { event }) => $.evolve({ canvas: (c) => answerCanvas(c, event, nonce) })

export const CanvasState = /* @__PURE__ */ Schema.Struct({
	shapes: Schema.Array(Shape),
	selection: Schema.Array(Schema.String),
	history: SceneHistory,
	tool: Schema.String,
	/** counts the shapes commands made, for their ids */
	made: Schema.Finite,
})
export type CanvasState = typeof CanvasState.Type

export const canvasState = (shapes: ReadonlyArray<Shape>, tool = "select"): CanvasState => ({
	shapes,
	selection: [],
	history: emptyHistory,
	tool,
	made: 0,
})

const asEdit = (state: CanvasState): Edit => ({
	shapes: state.shapes,
	selection: state.selection,
	history: state.history,
})
const fromEdit = (state: CanvasState, edit: Edit): CanvasState => ({ ...state, ...edit })

export const changeCanvas = (
	state: CanvasState,
	changes: ReadonlyArray<CanvasChange>,
	options: { readonly selection?: ReadonlyArray<string>; readonly group?: string } = {},
) => fromEdit(state, commit(asEdit(state), changes, options))

export const commandCanvas = (
	state: CanvasState,
	command: CanvasCommand,
	prefix: string,
): CanvasState => {
	const result = runCommand(
		state.shapes,
		state.selection,
		command,
		(n) => `${prefix}-${state.made + n}`,
	)
	return {
		...changeCanvas(state, result.changes, { selection: result.selection }),
		made: state.made + 64,
	}
}

/** What Mod+C kept: the copied shapes with their layers, and how many times they've been pasted. */
export const CanvasClipboard = /* @__PURE__ */ Schema.Struct({
	shapes: Schema.Array(Shape),
	pastes: Schema.Finite,
})
export type CanvasClipboard = typeof CanvasClipboard.Type

/** Where a paste goes: the middle of it, and the frame there. */
export interface PastePlace extends Point {
	readonly into: string | null
}

/** Copies the topmost of `ids` with everything inside them, in paint order. */
export const copyShapes = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
): CanvasClipboard => {
	const index = indexScene(shapes)
	const keep = new Set(
		topmost(index, ids).flatMap((id) => [id, ...descendantsOf(index, id).map((s) => s.id)]),
	)
	// where they are seen, so they land there whatever they are pasted into
	const placed = new Map(
		shapesOf(index, topmost(index, ids)).flatMap((s) =>
			keptInPlace(s, descendantsOf(index, s.id), turnOver(index, s), null).map(
				(each) => [each.id, each.patch] as const,
			),
		),
	)
	return {
		shapes: shapes.flatMap((s) =>
			keep.has(s.id) ? [placed.has(s.id) ? { ...s, ...placed.get(s.id) } : s] : [],
		),
		pastes: 0,
	}
}

/** The canvas with the clipboard pasted, and the clipboard to paste next. */
interface Pasted {
	readonly canvas: CanvasState
	readonly clipboard: CanvasClipboard
}

/**
 * Pastes the clipboard as new shapes and selects them. They land where they were copied from, on top
 * of the originals, in the parent they came from when it's still there. With one frame or group
 * selected (not one being pasted) they go into it instead: where they sat in their old frame, or in
 * its middle when that's outside it. Pasted `at` a place they are centred on it, in the frame `into`,
 * whatever is selected; a frame being pasted isn't put in itself.
 */
export const pasteCanvas = (
	state: CanvasState,
	clipboard: CanvasClipboard,
	prefix: string,
	at?: PastePlace,
): Pasted => {
	if (clipboard.shapes.length === 0) {
		return { canvas: state, clipboard }
	}
	const index = indexScene(state.shapes)
	const copied = new Set(clipboard.shapes.map((s) => s.id))
	const laid = at === undefined ? clipboard.shapes : centeredOn(clipboard.shapes, at)
	const rootShapes = laid.filter((s) => !copied.has(s.parent ?? ""))
	const picked = state.selection.length === 1 ? index.byId.get(state.selection[0] ?? "") : undefined
	const b = union(rootShapes.map((s) => box(s.x, s.y, s.w, s.h)))
	if (b === null) {
		return { canvas: state, clipboard }
	}
	// a frame takes what's pasted when it's selected and bigger than the copy: a copy pasted over its
	// twin lands beside it, not inside
	const roomy = (c: Shape) => b.w <= c.w && b.h <= c.h && (b.w < c.w || b.h < c.h)
	const into =
		at === undefined &&
		picked !== undefined &&
		isContainer(picked) &&
		picked.kind !== "instance" &&
		roomy(picked) &&
		!copied.has(picked.id) &&
		!ancestorsOf(index, picked.id).some((a) => copied.has(a.id))
			? picked
			: undefined
	let dx = 0,
		dy = 0
	if (into !== undefined && rootShapes.some((s) => (s.parent ?? null) !== into.id)) {
		const old = index.byId.get(rootShapes[0]?.parent ?? "")
		// one frame's places mean the same in another only where neither is turned
		const straight = turnIn(index, into.id) === null && turnIn(index, old?.id) === null
		const kept =
			old === undefined || !straight ? null : { x: b.x + into.x - old.x, y: b.y + into.y - old.y }
		const inside =
			kept !== null &&
			kept.x >= into.x &&
			kept.y >= into.y &&
			kept.x + b.w <= into.x + into.w &&
			kept.y + b.h <= into.y + into.h
		const room = boundsOf(index, into)
		const at = inside
			? kept
			: { x: Math.round(room.x + (room.w - b.w) / 2), y: Math.round(room.y + (room.h - b.h) / 2) }
		dx = at.x - b.x
		dy = at.y - b.y
	}
	const ids = new Map(clipboard.shapes.map((s, n) => [s.id, `${prefix}-${state.made + n}`]))
	const end = (e: Shape["from"]) =>
		e === undefined
			? undefined
			: {
					...e,
					x: e.x + dx,
					y: e.y + dy,
					...(e.shape !== undefined && { shape: ids.get(e.shape) ?? e.shape }),
				}
	// where the top of what is pasted goes
	const home = (parent: string | null) => {
		if (at !== undefined) {
			return at.into !== null && index.byId.has(at.into) && !copied.has(at.into) ? at.into : null
		}
		return into !== undefined ? into.id : parent !== null && index.byId.has(parent) ? parent : null
	}
	const shapes = laid.map((s): Shape => {
		const parent = s.parent ?? null
		const from = end(s.from),
			to = end(s.to)
		return {
			...s,
			id: ids.get(s.id) ?? s.id,
			parent: parent !== null && copied.has(parent) ? (ids.get(parent) ?? parent) : home(parent),
			x: s.x + dx,
			y: s.y + dy,
			...(from !== undefined && { from }),
			...(to !== undefined && { to }),
		}
	})
	const roots = rootShapes.map((s) => ids.get(s.id) ?? s.id)
	// into something turned they go once they are on the board, and stay where they are seen
	const turning = new Set(
		shapes.flatMap((s) => (roots.includes(s.id) && turnIn(index, s.parent) !== null ? [s.id] : [])),
	)
	const onBoard = shapes.map((s) => (turning.has(s.id) ? { ...s, parent: null } : s))
	const taken = shapes.flatMap((s) =>
		turning.has(s.id) ? [reparent([s.id], s.parent ?? null)] : [],
	)
	return {
		canvas: {
			...changeCanvas(state, [create(onBoard), ...taken], { selection: roots }),
			made: state.made + shapes.length,
		},
		clipboard: { ...clipboard, pastes: clipboard.pastes + 1 },
	}
}

/**
 * What a paste of `shapes` from the system clipboard pastes: the canvas's own clipboard when it holds
 * the same layers, else those layers.
 */
export const clipboardWith = (
	clipboard: CanvasClipboard,
	shapes: ReadonlyArray<Shape> | undefined,
): CanvasClipboard =>
	shapes === undefined ||
	(shapes.length === clipboard.shapes.length &&
		shapes.every((s, i) => s.id === clipboard.shapes[i]?.id))
		? clipboard
		: { shapes, pastes: 0 }

export const undoCanvas = (state: CanvasState) => fromEdit(state, undo(asEdit(state)))
export const redoCanvas = (state: CanvasState) => fromEdit(state, redo(asEdit(state)))

/** The viewport's requests an app answers the usual way. */
export type CanvasRequest =
	| { readonly _tag: "RequestedSelect"; readonly ids: ReadonlyArray<string> }
	| {
			readonly _tag: "RequestedChange"
			readonly changes: ReadonlyArray<CanvasChange>
			readonly group?: string | undefined
	  }
	| { readonly _tag: "RequestedCommand"; readonly command: CanvasCommand }
	| { readonly _tag: "RequestedTool"; readonly tool: string }
	| { readonly _tag: "RequestedUndo" }
	| { readonly _tag: "RequestedRedo" }

/** Answers one request: selection, changes, commands, the tool, undo and redo. Others leave it as is. */
export const answerCanvas = (
	state: CanvasState,
	e: CanvasViewportEvents,
	prefix: string,
): CanvasState => {
	switch (e._tag) {
		case "RequestedSelect":
			return { ...state, selection: e.ids }
		case "RequestedChange":
			return changeCanvas(state, e.changes, e.group === undefined ? {} : { group: e.group })
		case "RequestedCommand":
			return commandCanvas(state, e.command, prefix)
		case "RequestedTool":
			return { ...state, tool: e.tool }
		case "RequestedUndo":
			return undoCanvas(state)
		case "RequestedRedo":
			return redoCanvas(state)
		default:
			return state
	}
}

export { CanvasCommand }
