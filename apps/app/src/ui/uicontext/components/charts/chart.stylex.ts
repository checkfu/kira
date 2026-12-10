import * as stylex from "@stylexjs/stylex"
import { color } from "../tokens.stylex.ts"

// Chart colors. Eight categorical slots in a fixed order. The first follows the theme's accent, so a
// chart wears the brand; the blue it replaced is fifth. Neighbours stay apart for the common
// color-vision deficiencies, in light and in dark. Dark is its own set of steps, not an inversion. A
// series keeps its slot when others are hidden, so its color follows it. Some light slots sit under
// 3:1 on white, which is why every chart has a table view and a legend: color never carries identity
// alone.
//
// Theme a brand by replacing the slots with `stylex.createTheme(chart, { … })`, and check the new
// order for color-vision separation before shipping it.

/**
 * Chart colors: eight series slots, a magnitude scale and the grid. Set them with
 * `stylex.createTheme(chart, { … })` on an element around the charts.
 * @styling
 */
export const chart = stylex.defineVars({
	/** the theme's accent */
	s1: color.accent,
	s2: "light-dark(#f47230, #e76624)",
	s3: "light-dark(#00b894, #00a888)",
	s4: "light-dark(#f2a600, #d28e05)",
	s5: "light-dark(#257de0, #338ced)",
	s6: "light-dark(#008a17, #0aac23)",
	s7: "light-dark(#6a4ce2, #9887ef)",
	s8: "light-dark(#ec4647, #eb6263)",
	/** one hue, light to dark, for magnitude: a heatmap's cells */
	q0: "light-dark(#f0f0f2, #1c1c20)",
	q1: "light-dark(#b6d5f8, #0f4a96)",
	q2: "light-dark(#84b9f3, #1b64be)",
	q3: "light-dark(#519ced, #257de0)",
	q4: "light-dark(#2370cd, #519ced)",
	q5: "light-dark(#0e3d7e, #9dc8f7)",
	/** a hairline grid one step off the surface, never dashed */
	grid: "light-dark(#ececef, #232327)",
	/** the zero line and axis rule */
	axis: "light-dark(#c9c9cf, #45454d)",
	/** a series that's set back: the rest of a comparison, a sparkline's history */
	quiet: "light-dark(#c4c4cc, #4b4b55)",
})

/**
 * The color of the series being drawn. Each slot theme sets it for the marks inside.
 * @styling
 */
export const series = stylex.defineVars({ color: color.accent })
