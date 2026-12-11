import * as stylex from "@stylexjs/stylex"

/** Marks a citation chip's frame, so its source card shows while that chip is hovered or focused. */
export const citeHost = stylex.defineMarker()

/** How far a chip's invisible hit area reaches past it: on a touch screen it grows the 18px chip to 40px. */
export const citeTouch = stylex.defineVars({
	hitInset: { default: "0px", "@media (pointer: coarse)": "-11px" },
})
