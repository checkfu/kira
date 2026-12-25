import * as stylex from "@stylexjs/stylex"

// A terminal's surface. It is dark in both themes: the programs that draw in it pick their colours for
// a dark ground, and can't be told the page's theme.
export const terminal = stylex.defineVars({
	ground: "#111113",
	ink: "#ececf0",
	selection: "#3a3a44",
})
