import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

// A locked shape can't be picked on the canvas, so nothing on the shape itself can offer to
// unlock it. The board offers it for all of them at once, while any is locked.

/** The shapes hidden themselves: what "Show hidden" brings back. A hidden shape can't be picked either. */
export const hiddenIds = (shapes: ReadonlyArray<Shape>): ReadonlyArray<string> =>
	shapes.flatMap((shape) => (shape.hidden === true ? [shape.id] : []))

/** The shapes that are locked themselves: what "Unlock all" unlocks. */
export const lockedIds = (shapes: ReadonlyArray<Shape>): ReadonlyArray<string> =>
	shapes.flatMap((shape) => (shape.locked === true ? [shape.id] : []))
