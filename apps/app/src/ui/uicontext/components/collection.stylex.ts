import * as stylex from "@stylexjs/stylex"

/** How far a row checkbox's invisible hit area reaches past it: about 40px across on a touch screen. @internal */
export const collectionTouch = stylex.defineVars({
	// a list's bare 13px box
	checkInset: { default: "-4px", "@media (pointer: coarse)": "-16px" },
	// a list row's checkbox, whose cell clips at its 4px padding: on a touch screen it reaches toward the title instead
	checkInsetStart: { default: "-4px", "@media (pointer: coarse)": "-4px" },
	checkInsetEnd: { default: "-4px", "@media (pointer: coarse)": "-27px" },
	// a table's 22px slot that holds it
	slotInset: { default: "-4px", "@media (pointer: coarse)": "0px" },
})

/**
 * A table's lead column, which holds the row number, its checkbox and the row's tools. On a touch
 * screen each of those gets a 44px column of its own (and 1px for the border): the checkbox and peek, and open as well.
 * @styling
 */
export const tableLead = stylex.defineVars({
	/** the column's width */
	width: { default: "76px", "@media (pointer: coarse)": "89px" },
	/** its width when rows open their record */
	openable: { default: "76px", "@media (pointer: coarse)": "133px" },
})

/**
 * A record list's rows, as one: while the keyboard has a row (focus is visible inside), the
 * pointer's hover band stays off the others, so one row reads as current. @internal
 */
export const listRows = stylex.defineMarker()
