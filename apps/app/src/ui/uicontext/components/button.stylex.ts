import * as stylex from "@stylexjs/stylex"
import { color } from "./tokens.stylex.ts"

/**
 * A button's tone: its fill, the text on it, and its text color on a light fill. Each tone is a theme
 * of this group (see Button.ts).
 * @styling
 */
export const buttonTone = stylex.defineVars({
	/** the fill of a solid button, and the border and text of an outline one */
	tone: color.fg,
	/** the text on the fill */
	onTone: color.panel,
	/** the text of a ghost or soft button */
	toneText: color.fg,
})

/**
 * The main button of a form or a page (tone "primary"). The accent by default; an app whose color means
 * status or identity sets ink instead (`inkPrimary` in Button.ts) on its root, and every main button follows.
 * Unset, each button reads the theme's color where it is drawn, so a theme set below the page's root reaches it.
 * @styling
 */
export const buttonPrimary = stylex.defineVars({
	/** the fill; `color.accent` by default */
	tone: "initial",
	/** the text on the fill; `color.accentFg` by default */
	onTone: "initial",
	/** the text of a ghost or soft primary button; `color.accent` by default */
	toneText: "initial",
})
