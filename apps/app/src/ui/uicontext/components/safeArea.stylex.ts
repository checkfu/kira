import * as stylex from "@stylexjs/stylex"

// How far a phone's notch, rounded corners and home indicator reach in from each edge of the screen.
// A frame, bar or sheet that touches an edge pads its content by these, so it can paint to the edge
// while its controls stay clear. The page needs `viewport-fit=cover` in its viewport meta; without
// it the browser letterboxes the page and these are 0px. A frame shown inside a page instead of at
// the screen's edges, such as a preview or a dashboard tile, sets them to 0px with `insetFree` from
// AppShell.ts.
/** @internal */
export const safeArea = stylex.defineVars({
	top: "env(safe-area-inset-top, 0px)",
	right: "env(safe-area-inset-right, 0px)",
	bottom: "env(safe-area-inset-bottom, 0px)",
	left: "env(safe-area-inset-left, 0px)",
})
