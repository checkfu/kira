import { Schema } from "effect"

// A place in a document's text and a selection between two places: a block and the count of
// characters before it. Its own module, so what only keeps a range (a comment on a passage) doesn't
// load the editor's block model (../Blocks.ts, which re-exports these).

export const Point = /* @__PURE__ */ Schema.Struct({ block: Schema.String, offset: Schema.Number })
export type Point = typeof Point.Type

/** A selection: where it started and where it ends, in either order. */
export const Range = /* @__PURE__ */ Schema.Struct({ anchor: Point, focus: Point })
export type Range = typeof Range.Type
