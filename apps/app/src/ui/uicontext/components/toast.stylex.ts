import * as stylex from "@stylexjs/stylex"

/** What the Toast mount measures: how far the viewport rises. @internal */
export const toastVars = stylex.defineVars({
	/** how much of the bottom a sheet or a footer marked `data-toast-avoid` takes */
	lift: "0px",
})
