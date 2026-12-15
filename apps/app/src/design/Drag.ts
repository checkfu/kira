import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { LayerTold } from "@kira/board/Designs"
import type { Gesture } from "./Layers.ts"
import { SPACINGS } from "./Spacing.ts"

// What this page is dragging on the canvas, as one state: nothing, or one of six drags, each
// with what the others are told of it while it lasts. One pointer makes one drag: a drag that
// starts while another is going takes its place, and nothing of the earlier one is kept.

/** What a person drags a layer to, for now: see `Gesture`. */
export const GestureSchema = Schema.Struct({
	layer: Schema.String,
	styles: Schema.Record(Schema.String, Schema.String),
})

export const Drag = UiSchema.TaggedEnum({
	None: {},
	/** the selected layer turned by its handle: its turn when pressed, how far the handle stands above its middle, and how the layer stood */
	Turning: {
		from: Schema.Finite,
		reach: Schema.Finite,
		stood: Schema.Finite,
		said: GestureSchema,
	},
	/** a side or corner pulled */
	Sizing: { said: GestureSchema },
	/** a space in a flex frame pulled: which, and what it is now */
	Spacing: { spacing: Schema.Literals(SPACINGS), value: Schema.Finite, said: GestureSchema },
	/** a color pulled about in its picker */
	Tinting: { said: GestureSchema },
	/** a layer carried, and the layers picked with it that go as far */
	Moving: { said: GestureSchema, along: Schema.Array(GestureSchema) },
	/** a layer carried with alt held: it stays, and these copies are drawn where they would be put */
	Copying: { layers: Schema.Array(LayerTold) },
})
export type Drag = typeof Drag.Type

/** What the others are told this page is dragging a layer to; null when nothing, or only a copy. */
export const saidOf = (drag: Drag): Gesture | null =>
	drag._tag === "None" || drag._tag === "Copying" ? null : drag.said

/** The copies being carried, drawn beside the layers the canvas holds. */
export const copiesIn = (drag: Drag) => (drag._tag === "Copying" ? drag.layers : [])

/** Every layer this page draws moved for now: the one dragged, and those carried with it. */
export const shownBy = (drag: Drag): ReadonlyArray<Gesture> =>
	Drag.match(drag, {
		None: () => [],
		Turning: ({ said }) => [said],
		Sizing: ({ said }) => [said],
		Spacing: ({ said }) => [said],
		Tinting: ({ said }) => [said],
		Moving: ({ said, along }) => [said, ...along],
		Copying: () => [],
	})

/** Where a turn began: this turn's own start while it lasts, otherwise none. */
export const turnBegan = (drag: Drag, starting: boolean) =>
	!starting && drag._tag === "Turning"
		? { from: drag.from, reach: drag.reach, stood: drag.stood }
		: null

/**
 * A drag goes on, or starts: `next` is what it is now. Whatever was going, of the same kind or
 * another, is replaced whole.
 */
export const dragging = (_was: Drag, next: Exclude<Drag, { readonly _tag: "None" }>): Drag => next

/** The drag ends, or is let go: nothing is dragged. */
export const released = (_was: Drag): Drag => Drag.None()
