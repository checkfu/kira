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
