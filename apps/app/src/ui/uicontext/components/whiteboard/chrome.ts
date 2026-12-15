import * as stylex from "@stylexjs/stylex"
import {
	color,
	corner,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	weight,
} from "../tokens.stylex.ts"
import { visuallyHidden } from "../Sx.ts"

// The board's floating chrome: islands that sit over the canvas in its corners, and the square icon
// buttons inside them. Pressing scales a button down a touch; hover tints only on a mouse.

export const chrome = stylex.create({
	island: {
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		padding: space.xxs,
		borderRadius: corner.card,
		backgroundColor: color.overlay,
		// the kit's floating panel: a hairline a shade off the surface and a soft drop, not the theme's ink
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: `color-mix(in srgb, ${color.line} 18%, transparent)`,
		boxShadow: elevation.menu,
		pointerEvents: "auto",
	},
	icon: {
		position: "relative",
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: 36, "@media (pointer: coarse)": 44 },
		height: { default: 36, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: { default: color.fg, ":disabled": color.faint },
		fontFamily: "inherit",
		cursor: { default: "pointer", ":disabled": "default" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		scale: { default: 1, ":active:not(:disabled)": motion.press },
		transitionProperty: "scale, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	// the tool in hand: a tint of the accent with its icon in the accent, quiet beside the drawing
	iconOn: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 14%, ${color.panel})`,
		color: color.accent,
	},
	iconSoft: {
		backgroundColor: {
			default: color.selected,
			"@media (hover: hover) and (pointer: fine)": {
				default: color.selected,
				":hover": color.selected,
			},
		},
		color: color.accent,
	},
	sep: {
		flexShrink: 0,
		width: 1,
		height: 20,
		marginInline: space.xxs,
		backgroundColor: color.line,
	},
	panel: {
		display: "grid",
		alignContent: "start",
		gap: space.md,
		padding: space.md,
		borderRadius: corner.card,
		backgroundColor: color.overlay,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: `color-mix(in srgb, ${color.line} 18%, transparent)`,
		boxShadow: elevation.menu,
		pointerEvents: "auto",
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	// the size a design's inspector names its fields in: at 11px these were the smallest words on a board
	heading: { margin: 0, color: color.muted, fontSize: font.sm, fontWeight: weight.medium },
	text: { margin: 0, color: color.muted, fontSize: font.sm, lineHeight: leading.body },
})
