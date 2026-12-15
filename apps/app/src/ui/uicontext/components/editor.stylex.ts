import * as stylex from "@stylexjs/stylex"

// Editor's component tokens: the knobs a document needs that the semantic set doesn't have
// (reading sizes larger than the app's UI type, and the indent step). A theme overrides them with
// stylex.createTheme(editor, {...}) like any other group.

/**
 * A document's type sizes, indent and block gap. Set them with `stylex.createTheme(editor, { … })` on an
 * element around the editor.
 * @styling
 */
export const editor = stylex.defineVars({
	/** body text of a document */
	body: "16px",
	/** body text of a compact editor (a comment, a description in a dense app) */
	bodyCompact: "14px",
	lineHeight: "1.5",
	h1: "1.875em",
	h2: "1.5em",
	h3: "1.25em",
	/** one nesting level */
	indent: "1.625em",
	/** the space between blocks */
	gap: "2px",
	/** the width of a list marker or check box */
	marker: "1.625em",
})

/** How tall the `/` menu may be where it is, so it stays off the line being typed. @internal */
export const menuFit = stylex.defineVars({ room: "100dvh" })

/** How far the toolbar's edges fade, set while buttons are hidden past them. @internal */
export const toolbarFade = stylex.defineVars({ start: "0px", end: "0px" })
