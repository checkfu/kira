import { fieldsCarried } from "./Sync.ts"
import { copyShapes } from "../ui/uicontext/components/canvas/Editor.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

/** What is picked as the library takes it, or null when it can't: a picture is the board's own. */
export const forLibrary = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	board: string,
) => {
	const taken = copyShapes(shapes, ids).shapes
	if (taken.length === 0 || taken.some((shape) => shape.kind === "image")) {
		return null
	}
	const words = taken.map((shape) => (shape.text ?? "").trim()).find((text) => text !== "")
	return {
		name: (words ?? taken[0]?.name ?? "").slice(0, 80).trim() || "Item",
		// each says the board it is from, as a copy does: a mark for words from outside goes with them
		shapes: taken.map((shape) => fieldsCarried({ ...shape, copiedFrom: board })),
	}
}
