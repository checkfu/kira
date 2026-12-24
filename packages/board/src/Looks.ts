import { Schema } from "effect"
import { layersIn, fontsOf } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { PicturesHtml, picturesHtml } from "./CanvasHtml.ts"
import { FontSource, fontSources } from "./FontFile.ts"
import { drawnOf } from "./Instances.ts"
import { refusal } from "./Refused.ts"

/**
 * A look at a design or a whiteboard: an agent asks what only a browser knows, and a page that has
 * it open answers: a layer's picture, where layers are drawn and how large, what is selected, or
 * the whiteboard's picture. The page is told only a look's id on its live line, reads here what is
 * asked, and sends back its answer. This is what they agree on. With no page to ask, a design's
 * look is drawn from the same question by the server's own browser, where it has one.
 */

/** Where a page reads what is asked (GET), sends its answer (PUT), or says it has none (DELETE). */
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

const Fonts = Schema.Array(FontSource)

/** What a page is asked. `html` is whole top frames: a layer's size comes from what holds it. */
export const LookAsked = Schema.Union([
	/** a PNG of one layer */
	Schema.TaggedStruct("Picture", {
		html: PicturesHtml,
		layer: Schema.String,
		fonts: Fonts,
		scale: LookScale,
		region: Schema.NullOr(LookRegion),
		/** only the layer itself, without what is behind it or over it: a file of it */
		alone: Schema.optional(Schema.Boolean),
	}),
	/** a small picture of the top of a layer, in a kind that is few bytes (DesignThumbs.ts) */
	Schema.TaggedStruct("Thumb", {
		html: PicturesHtml,
		layer: Schema.String,
		fonts: Fonts,
		scale: Positive,
		region: LookRegion,
	}),
	/** where these layers are drawn, and these styles of each as computed */
	Schema.TaggedStruct("Layout", {
		html: PicturesHtml,
		layers: Schema.Array(Schema.String),
		styles: Schema.Array(Schema.String),
		fonts: Fonts,
	}),
	/** what its person has selected */
	Schema.TaggedStruct("Selection", {}),
	/** a PNG of a whiteboard: all its shapes as they are kept, and which to draw, none for all */
	Schema.TaggedStruct("Board", {
		shapes: Schema.Array(Schema.Json),
		/** what it is drawn on, by name (Whiteboards.ts Background); left out for the plain sheet */
		background: Schema.optionalKey(Schema.String),
		ids: Schema.Array(Schema.String),
		scale: LookScale,
	}),
])
export type LookAsked = typeof LookAsked.Type
export type PictureLook = Extract<LookAsked, { _tag: "Picture" }>
export type ThumbLook = Extract<LookAsked, { _tag: "Thumb" }>
export type BoardLook = Extract<LookAsked, { _tag: "Board" }>
export type LayoutLook = Extract<LookAsked, { _tag: "Layout" }>

/** A layer as a page drew it, in pixels from the top left corner of its top frame. */
export const LayerDrawn = Schema.Struct({
	id: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
	computed: Schema.Record(Schema.String, Schema.String),
})
export type LayerDrawn = typeof LayerDrawn.Type

/** What a page answers in words: a picture is answered as a PNG instead. */
export const LookTold = Schema.Union([
	Schema.TaggedStruct("Layout", { layers: Schema.Array(LayerDrawn) }),
	Schema.TaggedStruct("Selection", { layers: Schema.Array(Schema.String) }),
])
export type LookTold = typeof LookTold.Type

/** The fonts a design carries, as a look gives them. */
const carried = (canvas: Canvas) => fontSources(fontsOf(canvas))

/** The whole top frames these layers of a drawn design are in, each once, and the design's fonts. */
export const framesOf = (
	canvas: Canvas,
	ids: ReadonlyArray<string>,
): Pick<LayoutLook, "html" | "fonts"> => {
	const drawn = drawnOf(canvas, ids)
	const tops = new Map<string, Layer>()
	for (const id of ids) {
		let at = drawn.layers.get(id)
		for (let steps = 0; at !== undefined && steps <= drawn.layers.size; steps += 1) {
			if (at.parent === null) {
				tops.set(at.id, at)
				break
			}
			at = drawn.layers.get(at.parent)
		}
	}
	return {
		html: PicturesHtml.make([...tops.values()].map((top) => picturesHtml(canvas, top)).join("\n")),
		fonts: carried(canvas),
	}
}

/**
 * A layer as it is looked at: with the top frame it is in, whole, since a layer's size and place
 * come from what holds it. A layer that is hidden, or in one that is, draws nothing: refused.
 */
export const lookedAt = (
	canvas: Canvas,
	id: string,
): Pick<PictureLook, "html" | "layer" | "fonts"> & { readonly name: string } => {
	const drawn = drawnOf(canvas, id)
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
		html: picturesHtml(canvas, top),
		layer: id,
		name: layer.name,
		fonts: carried(canvas),
	}
}
