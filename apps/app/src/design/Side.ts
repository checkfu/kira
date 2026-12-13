import { Schema } from "effect"
import { UiSchema } from "effect/ui"

// What a design shows beside its canvas: the inspector, or the comments with at most one of
// them open. One state, and every move between its values here.

export const Side = UiSchema.TaggedEnum({
	Inspector: {},
	Comments: { open: Schema.NullOr(Schema.String) },
})
export type Side = typeof Side.Type

/** The Comments button: shows the comments with none open, or goes back to the inspector. */
export const toggled = (side: Side): Side =>
	Side.match(side, {
		Inspector: () => Side.Comments({ open: null }),
		Comments: () => Side.Inspector(),
	})

/** A comment is opened: the comments show with it open, whatever was beside the canvas. */
export const opening = (id: string): Side => Side.Comments({ open: id })

/** The open comment is let go: the comments stay, with none open. */
export const closed = (side: Side): Side =>
	Side.match(side, {
		Inspector: () => side,
		Comments: () => Side.Comments({ open: null }),
	})

/** The comments are shown, keeping the one open if they already were. */
export const shown = (side: Side): Side =>
	Side.match(side, {
		Inspector: () => Side.Comments({ open: null }),
		Comments: () => side,
	})

/** The comment that is open, if the comments show and one is. */
export const openComment = (side: Side): string | null =>
	Side.match(side, { Inspector: () => null, Comments: ({ open }) => open })
