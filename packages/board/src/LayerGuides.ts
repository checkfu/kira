import { Option, Schema } from "effect"

// Layout guides on a frame: columns, rows or a square grid, drawn over it while it is designed
// and met by what is carried or sized in it. They belong to the design, so every screen and bot
// sees them, but they are no part of what it draws: no export or copied code holds them.
//
// A layer keeps them as text, a list as JSON, in one slot (Canvas.ts `guides`); this is what that
// text may say.

export const GuidePattern = Schema.Literals(["columns", "rows", "grid"])
export type GuidePattern = typeof GuidePattern.Type

/** Where a row of tracks sits when they have a size of their own: stretched to fill, or to a side. */
export const GuideAlign = Schema.Literals(["stretch", "start", "center", "end"])
export type GuideAlign = typeof GuideAlign.Type

/** The most guides one frame may have, and the most columns or rows each. */
export const GUIDES_MOST = 6
export const TRACKS_MOST = 100

const Space = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10_000 }))

export const Guide = Schema.Struct({
	id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
	pattern: GuidePattern,
	/** how many columns or rows */
	count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: TRACKS_MOST })),
	/** the space between columns or rows */
	gutter: Space,
	/** the space before the first and after the last, for tracks stretched */
	margin: Space,
	/** a column's or row's own size when it is not stretched; a square grid's cell */
	size: Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
	/** left out: stretch */
	align: Schema.optional(GuideAlign),
	/** left out: shown */
	visible: Schema.optional(Schema.Boolean),
})
export type Guide = typeof Guide.Type

export const Guides = Schema.Array(Guide).check(Schema.isMaxLength(GUIDES_MOST))

const read = Schema.decodeUnknownOption(Schema.fromJsonString(Guides))

/** A frame's guides from the text it keeps them in; none for null, or for text that says something else. */
export const guidesIn = (text: string | null): ReadonlyArray<Guide> =>
	text === null ? [] : Option.getOrElse(read(text), () => [])

/** Whether text is guides a frame may keep: a list of them, none twice, each in range. */
export const guidesKept = (text: string): boolean => {
	const found = guidesIn(text)
	return Option.isSome(read(text)) && new Set(found.map((each) => each.id)).size === found.length
}

/** The text a frame keeps guides in: null for none. */
export const guidesText = (guides: ReadonlyArray<Guide>): string | null =>
	guides.length === 0 ? null : JSON.stringify(guides)
