import * as stylex from "@stylexjs/stylex"
import { boardCss } from "../canvas/Color.ts"
import { color, corner, stroke } from "../tokens.stylex.ts"

// A color to pick: a chip of it inside a button, ringed when it is the one picked. The Style panel's
// rows and the palette behind them draw the same one.

export const swatchStyles = stylex.create({
	swatch: {
		display: "grid",
		placeItems: "center",
		// room for the picked ring on every swatch, so picking one never moves the row; a finger's
		// 44px target. Six of them and the line between make one row on a 390px phone
		width: { default: 28, "@media (pointer: coarse)": 44 },
		height: { default: 28, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: "transparent",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	// each swatch carries the same ring, clear until it is the one picked: a 2px gap, then 2px of accent
	chip: {
		width: 20,
		height: 20,
		borderRadius: corner.tag,
		boxShadow: `0 0 0 2px transparent, 0 0 0 4px transparent, inset 0 0 0 ${stroke.hairline} ${color.line}`,
	},
	chipOn: {
		boxShadow: `0 0 0 2px ${color.overlay}, 0 0 0 4px ${color.accent}, inset 0 0 0 ${stroke.hairline} ${color.line}`,
	},
	// content color: the no-color swatch: a red slash on white, as a drawing would show it
	clear: {
		backgroundImage:
			"linear-gradient(135deg, transparent 45%, #E03131 45%, #E03131 55%, transparent 55%)",
		backgroundColor: "#FFFFFF",
	},
})

const dyn = stylex.create({ fill: (backgroundColor: string) => ({ backgroundColor }) })

/** A chip's color, as the board shows it in this theme; the slash for none. */
export const swatchFill = (value: string | null) =>
	value === null ? swatchStyles.clear : dyn.fill(boardCss(value))
