import * as stylex from "@stylexjs/stylex"
import { color, density } from "./tokens.stylex.ts"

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

/**
 * The shell's tones, from the theme's own colours. The ground the sidebar sits on is drawn most of
 * the way to the page's panel, so the two read as one family rather than a hard split; a sidebar's
 * labels read as text (a step under the page's own), its open row as a faint fill.
 */
export const shellTones = stylex.defineVars({
	ground: `color-mix(in srgb, ${color.app} 40%, ${color.panel})`,
	navLabel: `color-mix(in srgb, ${color.fg} 82%, transparent)`,
	navCurrent: `color-mix(in srgb, ${color.fg} 6%, transparent)`,
})
