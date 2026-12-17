import type { Layer } from "./StageTypes.ts"

// What a press on a layer carries. A frame the page made of its own about a layer added on empty
// canvas is one thing with it there, for as long as it holds just that layer: a press on the layer
// carries the frame, and the layer rides in it.

/** What is read of the layers to say what a press on one of them carries. */
type Held = Pick<Layer, "id" | "parent" | "around" | "deleted">

/**
 * The layer a press on `layer` carries: the frame that holds it, while that frame was made about
 * what it holds (`around`) and `layer` is the only layer of it not gone; otherwise the layer itself.
 */
export const carriedOf = (layers: ReadonlyArray<Held>, layer: string): string => {
	const frame = layers.find((each) => each.id === layers.find((own) => own.id === layer)?.parent)
	if (frame === undefined || frame.around !== true) {
		return layer
	}
	const held = layers.filter((each) => each.parent === frame.id && !each.deleted)
	return held.length === 1 && held[0]?.id === layer ? frame.id : layer
}
