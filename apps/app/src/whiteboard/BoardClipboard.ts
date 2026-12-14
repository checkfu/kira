import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { layersHtml, layersJson } from "../ui/uicontext/components/canvas/Clipboard.ts"
import { copyShapes } from "../ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { copyLayers } from "../ui/uicontext/components/canvas/ExportFile.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

// A whiteboard's copy on the system clipboard, so it pastes in another board, and as a picture in
// any other app. The board keeps its own copy too, for a browser that refuses the clipboard.

/** What a copy of `ids` puts on the clipboard: the shapes as HTML with their picture, and as text. */
export const forClipboard = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
): { readonly html: string; readonly json: string } | null => {
	const taken = copyShapes(shapes, ids).shapes
	if (taken.length === 0) {
		return null
	}
	const picture = sceneToSvg(shapes, { sketch: true, background: "#FFFFFF", padding: 24 }, ids)
	return { html: layersHtml(taken, picture?.svg ?? null), json: layersJson(taken) }
}

/** Puts a copy on the system clipboard. A browser that refuses leaves the board's own copy. */
export const KeepCopy = Command.make(
	"whiteboard/KeepCopy",
	{ args: { html: Schema.String, json: Schema.String } },
	(copy) => copyLayers(copy).pipe(Effect.ignore),
)
