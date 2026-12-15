import * as stylex from "@stylexjs/stylex"

// The colors of canvas chrome: the selection blue, the guide and measurement reds, the component
// purple, and the canvas behind the frames. They're the category's shared language, so people read
// them at a glance; a theme can still replace them.

/**
 * Canvas chrome colors. Set them with `stylex.createTheme(canvasColor, { … })` on an element around
 * the canvas.
 * @styling
 */
export const canvasColor = stylex.defineVars({
	/** behind the frames */
	stage: "light-dark(#f3f3f4, #1c1c1f)",
	/** a whiteboard's surface: SHEET in Color.ts */
	sheet: "light-dark(#ffffff, #121212)",
	dot: "light-dark(rgb(24 24 27 / 0.16), rgb(250 250 250 / 0.12))",
	pixel: "light-dark(rgb(24 24 27 / 0.08), rgb(250 250 250 / 0.08))",
	selection: "light-dark(#0b84f3, #3d9cff)",
	/** text and marks on the chrome colors: selection, agent and a person's cursor */
	selectionFg: "#ffffff",
	handle: "#ffffff",
	guide: "light-dark(#ec2d72, #ff4f8f)",
	measure: "light-dark(#e5482b, #ff6a4d)",
	component: "light-dark(#8a3ffc, #b28cff)",
	/** an agent at work: the frames it's drawing */
	agent: "light-dark(#5b5bd6, #9b9eff)",
	frameLabel: "light-dark(#6b6b73, #9a9aa3)",
	/** a whiteboard frame's line and its name */
	boardFrame: "#bbbbbb",
	boardFrameName: "light-dark(#999999, #7a7a7a)",
	/** the frame label of a frame people may edit, when selected */
	wire: "light-dark(#0b84f3, #3d9cff)",
	/** the presenter's laser trail */
	laser: "light-dark(#ff3b30, #ff453a)",
})
