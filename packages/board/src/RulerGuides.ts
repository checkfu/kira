import { Option, Schema } from "effect"

// A page's ruler guides: lines dragged out of the rulers, across the whole page. A vertical one
// stands at an x of the page's own pixels, a horizontal one at a y. Kept as JSON text, `{"x":[..],"y":[..]}`,
// and what a layer carried or sized snaps to.

/** The most of them on one page, along each side. */
export const RULER_GUIDES_MOST = 100

export const RulerGuides = Schema.Struct({
	x: Schema.Array(Schema.Finite).check(Schema.isMaxLength(RULER_GUIDES_MOST)),
	y: Schema.Array(Schema.Finite).check(Schema.isMaxLength(RULER_GUIDES_MOST)),
})
export type RulerGuides = typeof RulerGuides.Type

const Text = Schema.fromJsonString(RulerGuides)

/** The guides a page keeps, as text. Nothing for none: the page then holds no text at all. */
export const rulerGuidesText = (guides: RulerGuides): string =>
	guides.x.length === 0 && guides.y.length === 0 ? "" : Schema.encodeSync(Text)(guides)

/** The guides held in text; none for none, or for text that is not a list of them. */
export const rulerGuidesIn = (text: string | null | undefined): RulerGuides =>
	text === undefined || text === null || text === ""
		? { x: [], y: [] }
		: Option.getOrElse(Schema.decodeUnknownOption(Text)(text), () => ({ x: [], y: [] }))

/** Whether text is a list of guides, or nothing. */
export const isRulerGuides = (text: string): boolean =>
	text === "" || Option.isSome(Schema.decodeUnknownOption(Text)(text))
