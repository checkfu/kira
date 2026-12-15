import { Schema } from "effect"
import { layersIn, fontsOf } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { layerHtml } from "./CanvasHtml.ts"
import { drawnCanvas } from "./Instances.ts"
import { refusal } from "./Refused.ts"

/**
 * A look at a design: an agent asks to see a layer, and a page that has the design open draws it.
 * The server has no browser, so it asks one that is there; the page is told only a look's id on
 * its live line, reads here what to draw, and sends back a PNG. This is what the two agree on.
 */

/** Where a page reads what to draw (GET), sends its picture (PUT), or says it could not (DELETE). */
export const LOOK_PATH = "/api/looks/"

/** The most bytes one picture may have: what an agent is shown in one answer. */
export const LOOK_BYTES = 3_000_000

/** The longest side of a picture, in pixels. A look past it is drawn smaller, and says so. */
export const LOOK_SIDE = 8000

const Positive = Schema.Finite.check(Schema.isGreaterThan(0))

/** A part of a layer, in its own pixels from its top left corner. */
export const LookRegion = Schema.Struct({
	x: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
	y: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
	width: Positive,
	height: Positive,
})
export type LookRegion = typeof LookRegion.Type

/** How many times its drawn size a look is. */
export const LookScale = Schema.Finite.check(Schema.isBetween({ minimum: 0.5, maximum: 2 }))

/** What a page draws for a look: the whole top frame, and the layer in it to show. */
export const LookAsked = Schema.Struct({
	html: Schema.String,
	layer: Schema.String,
	fonts: Schema.Array(Schema.Struct({ family: Schema.String, file: Schema.String })),
	scale: LookScale,
	region: Schema.NullOr(LookRegion),
})
export type LookAsked = typeof LookAsked.Type

/**
 * A layer as it is looked at: with the top frame it is in, whole, since a layer's size and place
 * come from what holds it. A layer that is hidden, or in one that is, draws nothing: refused.
 */
export const lookedAt = (
	canvas: Canvas,
	id: string,
): Pick<LookAsked, "html" | "layer" | "fonts"> & { readonly name: string } => {
	const drawn = drawnCanvas(canvas)
	const layer = drawn.layers.get(id)
	if (layer === undefined || layer.deleted) {
		throw refusal("NotFound", "The design has no layer with that id: its outline lists them.")
	}
	let top: Layer = layer
	for (let steps = 0; steps <= drawn.layers.size; steps += 1) {
		if (top.hidden) {
			throw refusal(
				"BadInput",
				"That layer is hidden, or inside one that is, so there is nothing to see.",
			)
		}
		const above = top.parent === null ? undefined : drawn.layers.get(top.parent)
		if (above === undefined) {
			break
		}
		top = above
	}
	// its top frame was deleted, or its page: it is in the file, and drawn nowhere
	if (!layersIn(drawn, { page: top.page ?? "" }).includes(top)) {
		throw refusal("NotFound", "The design has no layer with that id: its outline lists them.")
	}
	return {
		html: layerHtml(canvas, top, { tokens: true }),
		layer: id,
		name: layer.name,
		fonts: fontsOf(canvas).map(({ family, file }) => ({ family, file })),
	}
}
