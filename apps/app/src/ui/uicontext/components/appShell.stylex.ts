import * as stylex from "@stylexjs/stylex"
import { density } from "./tokens.stylex.ts"

/**
 * The widths a person drags in the app shell. The shell's view sets them on its frame from the Model;
 * these are the widths before anyone drags: the sidebar's comes from the theme.
 * @internal
 */
export const shellVars = stylex.defineVars({
	sidebar: `calc(${density.sidebar} + 4px)`,
	panel: "380px",
	/** the sidebar beside the page: "none" while it's collapsed */
	sidebarDisplay: "flex",
	/** the button that brings a collapsed sidebar back: "flex" while it's collapsed */
	toggleDisplay: "none",
})
