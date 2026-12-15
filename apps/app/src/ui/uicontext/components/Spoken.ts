import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx, visuallyHidden } from "./Sx.ts"

// A control whose face is shorthand for what it says: a row that shows "+36 −6" and means "36 lines
// added, 6 removed", an avatar that shows "AO" and means "Your account, Ada Okafor". Put this in its
// children instead of an aria-label, which would contradict the text the face shows.
//
// Start `words` with the label people see (the row's title), so voice control can say it.
//
//   h.a.attrs({ href }).children(...Spoken(h, "Dark mode for settings, 36 lines added", title, stat))

const styles = stylex.create({
	// the face keeps its place in the layout: its children lay out as the control's own
	face: { display: "contents" },
})

/** The words a screen reader hears, and the face everyone sees, kept out of the spoken name. */
export const Spoken = <M>(
	h: Html.H<M>,
	words: string,
	...face: View.Children<M, never>
): ReadonlyArray<View.Content<M>> => [
	h.span.attrs(sx(visuallyHidden)).children(words),
	h.span.attrs({ "aria-hidden": "true", ...sx(styles.face) }).children(...face),
]
