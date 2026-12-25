import { seen } from "@kira/board/SketchTurn"
import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { SHEET } from "../ui/uicontext/components/canvas/Color.ts"
import { layersHtml, layersJson } from "../ui/uicontext/components/canvas/Clipboard.ts"
import { copyShapes } from "../ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { copyLayers } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { applyChanges, indexScene, moveChanges } from "../ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

// A whiteboard's copy on the system clipboard, so it pastes in another board, and as a picture in
// any other app. The board keeps its own copy too, for a browser that refuses the clipboard.

/**
 * What a copy of `ids` puts on the clipboard: the shapes as HTML with their picture, and as text.
 * Each says the board it is from, whose mark for words from outside goes with them.
 */
export const forClipboard = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	board: string,
	/** what the board is drawn on, as its color in the light */
	sheet: string = SHEET.light,
): { readonly html: string; readonly json: string } | null => {
	const taken = copyShapes(shapes, ids).shapes.map((shape) => ({ ...shape, copiedFrom: board }))
	if (taken.length === 0) {
		return null
	}
	const picture = sceneToSvg(shapes, { sketch: true, background: sheet, padding: 24 }, ids)
	return { html: layersHtml(taken, picture?.svg ?? null), json: layersJson(taken) }
}

/** Puts a copy on the system clipboard. A browser that refuses leaves the board's own copy. */
export const KeepCopy = AppCommand.make(
	"whiteboard/KeepCopy",
	{ args: { html: Schema.String, json: Schema.String } },
	(copy) => copyLayers(copy).pipe(Effect.ignore),
)

/** How far a copy steps aside from the shape it would cover, across and down. */
export const COPY_STEP = 10

/** The most steps a copy takes: a board with that many twins in a row is left as it lands. */
const MOST_STEPS = 50

/**
 * A board's shapes once `made` (a duplicate's or a paste's new shapes, by their top ids) are in it,
 * with the new ones stepped aside while they would cover a twin: a shape that was on the board
 * `before`, of the same kind, at the same place and size. On a twin a copy cannot be seen, so the
 * key seems to do nothing. A copy that covers no twin stays where it landed: a paste after a cut
 * goes back where it was cut from. What was on the board before is never moved.
 */
export const steppedAside = (
	before: ReadonlyArray<Shape>,
	after: ReadonlyArray<Shape>,
	made: ReadonlyArray<string>,
): ReadonlyArray<Shape> => {
	const old = new Set(before.map((each) => each.id))
	const fresh = new Set(after.flatMap((each) => (old.has(each.id) ? [] : [each.id])))
	const tops = made.filter((id) => fresh.has(id))
	const covers = (shapes: ReadonlyArray<Shape>) => {
		const index = indexScene(shapes)
		return tops.some((id) => {
			const found = index.byId.get(id)
			if (found === undefined) {
				return false
			}
			const one = seen(index, found)
			return shapes.some((other) => {
				if (fresh.has(other.id) || other.kind !== one.kind) {
					return false
				}
				const twin = seen(index, other)
				return twin.x === one.x && twin.y === one.y && twin.w === one.w && twin.h === one.h
			})
		})
	}
	let shapes = after
	for (let step = 0; step < MOST_STEPS && covers(shapes); step++) {
		shapes = applyChanges(shapes, [moveChanges(shapes, tops, COPY_STEP, COPY_STEP)])
	}
	return shapes
}
