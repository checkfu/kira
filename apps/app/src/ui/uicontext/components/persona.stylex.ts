import * as stylex from "@stylexjs/stylex"

// Component tokens for persona avatars: ten saturated colors that read as one family at 16px and in
// both themes (a touch brighter in dark) and the eyes' white. Their motion uses the kit's `motion` curves.
/**
 * Persona colors, one per `color`, and the eyes. Set them with `stylex.createTheme(personaColor, { … })`
 * on an element around the avatars.
 * @styling
 */
export const personaColor = stylex.defineVars({
	brown: "light-dark(#8b5e3c, #a87650)",
	red: "light-dark(#e5484d, #f2555a)",
	orange: "light-dark(#f76b15, #ff801f)",
	amber: "light-dark(#f5a524, #ffb224)",
	green: "light-dark(#30a46c, #3dd68c)",
	teal: "light-dark(#12a594, #0ac5b3)",
	blue: "light-dark(#3e7bfa, #5b8ffa)",
	purple: "light-dark(#8e4ec6, #a875ff)",
	pink: "light-dark(#e93d82, #f65aa0)",
	gray: "light-dark(#71717a, #8b8b94)",
	eye: "#ffffff",
})
