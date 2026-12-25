import { HtmlSubscription } from "effect/ui/html"
import { NARROW } from "./ui/uicontext/components/AppShell.ts"

// The frame's narrow width, for a page whose parts change there and not only their look: what a
// menu holds, which buttons stand in a bar. The shell fills the window, so the window's width is
// the frame's: below AppShell's NARROW the rail is a bar along the bottom and the sidebar a drawer.
// A page keeps `narrow` in its model, told by `onNarrow`; a server render and a test without
// media queries draw the wide page.

/** The window is as narrow as the frame's phone layout. */
export const NARROW_QUERY = `(max-width: ${NARROW - 1}px)`

/** Tells a page when the window turns narrow or wide, and once at the start. */
export const onNarrow = <Msg>(handler: (narrow: boolean) => Msg) =>
	HtmlSubscription.onMediaQuery(NARROW_QUERY, handler)

/**
 * No room in a header's line for a button for each thing that may be done: it is in one menu. SEEN at
 * 760 on a session's page and a chat's: no title, and the last buttons cut off.
 */
const TIGHT_QUERY = "(max-width: 1099px)"

/** Tells a page when its header's room turns tight or ample, and once at the start. */
export const onTight = <Msg>(handler: (tight: boolean) => Msg) =>
	HtmlSubscription.onMediaQuery(TIGHT_QUERY, handler)
