import * as stylex from "@stylexjs/stylex"
import { color } from "./tokens.stylex.ts"

/**
 * The Data Grid's and the Tree Table's colors. Set them with `stylex.createTheme(gridVars, { … })` on an element around the table. Unset, each reads the theme's token where it is drawn.
 * @styling
 */
export const gridVars = stylex.defineVars({
	/** the header row's background; `color.panel` by default */
	headerBackground: "initial",
	/** the header row's text; `color.muted` by default */
	headerText: "initial",
	/** the lines between rows and between columns; `color.line` by default */
	line: "initial",
})

/** The line as drawn, for a frozen column's edge, which a shadow draws. @internal */
export const gridEdge = stylex.defineVars({ line: color.line })
