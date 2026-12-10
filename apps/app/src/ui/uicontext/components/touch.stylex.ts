import * as stylex from "@stylexjs/stylex"

/**
 * How far a small control's invisible ::after reaches past each edge, so a finger gets 44×44px around
 * its middle (`touchTarget` in tokens/source.ts). Nothing on a mouse, and nothing once the control is
 * that big already. Its percentages are the control's own size: use it as a positioned control's
 * ::after insetInline and insetBlock.
 * @internal
 */
export const touchArea = stylex.defineVars({
	reach: { default: "0px", "@media (pointer: coarse)": "min(0px, calc(50% - 22px))" },
	/** The ::after's content: none on a mouse, so there's no box at all; empty on a coarse pointer. */
	content: { default: "none", "@media (pointer: coarse)": '""' },
})
