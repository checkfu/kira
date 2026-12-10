import * as stylex from "@stylexjs/stylex"
import { icon } from "./tokens.stylex.ts"

// A line icon's stroke as a share of the theme's icon stroke (1.5px in the default), so a theme with a
// heavier or lighter line moves every icon with it. Each key is the width in the default: `w150` is the
// theme's own stroke, `w180` a little bolder. Put it on the stroked element and keep its
// `stroke-width` attribute, which shows wherever the class doesn't.
export const iconStroke = stylex.create({
	w120: { strokeWidth: `calc(${icon.stroke} * 1.2 / 1.5)` },
	w125: { strokeWidth: `calc(${icon.stroke} * 1.25 / 1.5)` },
	w130: { strokeWidth: `calc(${icon.stroke} * 1.3 / 1.5)` },
	w135: { strokeWidth: `calc(${icon.stroke} * 1.35 / 1.5)` },
	w140: { strokeWidth: `calc(${icon.stroke} * 1.4 / 1.5)` },
	w150: { strokeWidth: icon.stroke },
	w160: { strokeWidth: `calc(${icon.stroke} * 1.6 / 1.5)` },
	w165: { strokeWidth: `calc(${icon.stroke} * 1.65 / 1.5)` },
	w170: { strokeWidth: `calc(${icon.stroke} * 1.7 / 1.5)` },
	w175: { strokeWidth: `calc(${icon.stroke} * 1.75 / 1.5)` },
	w180: { strokeWidth: `calc(${icon.stroke} * 1.8 / 1.5)` },
	w190: { strokeWidth: `calc(${icon.stroke} * 1.9 / 1.5)` },
	w200: { strokeWidth: `calc(${icon.stroke} * 2 / 1.5)` },
	w220: { strokeWidth: `calc(${icon.stroke} * 2.2 / 1.5)` },
	w250: { strokeWidth: `calc(${icon.stroke} * 2.5 / 1.5)` },
})
