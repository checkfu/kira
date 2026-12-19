import { Schema } from "effect"
import { PasteSource } from "./Clipboard.ts"
import { Shape } from "./Scene.ts"

// A paste asked for from outside the canvas, such as from its menu. Mod+V hears the browser's paste
// event, which a menu's item never gets: the app reads the clipboard itself and hands over what it
// found, and the canvas puts it where Mod+V would.

/** Layers from `outside` go where `x` and `y` say on screen, or in the middle of the view. */
export const PasteAsk = /* @__PURE__ */ Schema.Struct({
	/** counts the asks: each new one pastes once */
	ask: Schema.Int,
	/** asked for in the menu a right-click opens: it goes where that was opened */
	menu: Schema.optional(Schema.Boolean),
	what: Schema.Union([
		/** nothing the canvas can read: its own last copy */
		Schema.TaggedStruct("Own", {}),
		Schema.TaggedStruct("Layers", {
			shapes: Schema.Array(Shape),
			outside: Schema.optional(Schema.Boolean),
			source: Schema.optional(PasteSource),
			x: Schema.optional(Schema.Finite),
			y: Schema.optional(Schema.Finite),
		}),
		Schema.TaggedStruct("Text", { text: Schema.String }),
		/** a picture, at its own size; `preview` when `src` is local and the app stores it (`uploads`) */
		Schema.TaggedStruct("Picture", {
			name: Schema.String,
			src: Schema.String,
			w: Schema.Finite,
			h: Schema.Finite,
			preview: Schema.optional(Schema.Struct({ size: Schema.Finite, type: Schema.String })),
		}),
	]),
})
export type PasteAsk = typeof PasteAsk.Type
