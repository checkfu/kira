import * as stylex from "@stylexjs/stylex"
import { color } from "./tokens.stylex.ts"

/**
 * The Inbox's row colors. Set them with `stylex.createTheme(inboxVars, { … })` on an element around the inbox. Unset, each reads the theme's token where it is drawn.
 * @styling
 */
export const inboxVars = stylex.defineVars({
	/** the open row's background; `color.selected` by default */
	current: "initial",
	/** the dot on an unread row; `color.accent` by default */
	unread: "initial",
})

/**
 * Marks a row of the inbox, so its tools answer to a pointer or focus on that row. Its own marker:
 * the list may stand in a frame that carries the default one, and the pointer is always in that.
 */
export const inboxRow = stylex.defineMarker()
