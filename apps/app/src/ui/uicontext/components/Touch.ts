import * as stylex from "@stylexjs/stylex"
import { touchArea } from "./touch.stylex.ts"
import { density, stroke } from "./tokens.stylex.ts"

// A small control a finger can still hit. On a coarse pointer an invisible ::after grows its hit area
// to 44×44px around its middle; what's drawn stays the same size. Put `touch.target` before the
// control's own styles: it makes the control `position: relative`, which a positioned control
// overrides. Keep neighbours 44px apart, middle to middle, or one takes the other's taps.
//
// `touch.words` is for a link inside a line of words: it runs on with them and may take two lines, so
// its reach is its own padding above and below, which moves no line of text. It is positioned, so it
// lies over the words around it and a tap on them, that near, is its own.
//
// `touch.fieldFrame` is the border around a field that sits inside it (an input with buttons or text
// beside it, a file input laid over its box). The field fills the frame's inside, so on a coarse
// pointer the frame grows by its border and the field is still a whole target.

export const touch = stylex.create({
	target: {
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	words: {
		position: { default: null, "@media (pointer: coarse)": "relative" },
		// a line of words is drawn about 1.2em high: half of what is left to 44px, above and below
		paddingBlock: { default: null, "@media (pointer: coarse)": "calc(22px - 0.6em)" },
	},
	fieldFrame: {
		boxSizing: "border-box",
		minBlockSize: {
			default: density.field,
			"@media (pointer: coarse)": `calc(${density.field} + 2 * ${stroke.control})`,
		},
		borderWidth: stroke.control,
		borderStyle: "solid",
	},
})
