import * as stylex from "@stylexjs/stylex"

/**
 * What a custom theme's inline values can't ask a media query: the touch target on a coarse pointer,
 * and whether the reader asked for less motion. ./CustomTheme.ts writes `max(28px, reach.touch)` and
 * `calc(200ms * reach.motion)` so a theme set at run time keeps both rules.
 * @internal
 */
export const reach = stylex.defineVars({
	touch: { default: "0px", "@media (pointer: coarse)": "44px" },
	motion: { default: "1", "@media (prefers-reduced-motion: reduce)": "0" },
})
