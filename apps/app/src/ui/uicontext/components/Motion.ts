import * as stylex from "@stylexjs/stylex"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, motion } from "./tokens.stylex.ts"

// Shared motion, so every menu and popover grows and leaves the same way.

const keyed: ReadonlySet<string> = new Set([
	"input-change",
	"input-clear",
	"list-navigation",
	"escape-key",
	"focus-out",
])

/**
 * Whether a combobox opened or closed from the keyboard (typing, arrows, Escape, Tab away), so its
 * popup should skip the animation: set `data-instant` on it when this is true.
 */
export const keyedChange = (reason: string): boolean => keyed.has(reason)

// a band of light crossing a box, moved by transform so the box isn't repainted every frame
const sweep = stylex.keyframes({
	from: { transform: "translateX(-100%)" },
	to: { transform: "translateX(100%)" },
})

const band = {
	content: "''",
	position: "absolute",
	inset: 0,
	pointerEvents: "none",
	transform: "translateX(-100%)",
	animationName: { default: sweep, "@media (prefers-reduced-motion: reduce)": "none" },
	animationDuration: motion.sweep,
	animationIterationCount: "infinite",
	animationTimingFunction: "linear",
} as const

export const motionStyles = stylex.create({
	/**
	 * A kit menu or popover's popup: it grows from its trigger, leaves faster than it came, and doesn't
	 * animate at all when the keyboard opened or closed it (`data-instant`).
	 */
	popup: {
		transformOrigin: "var(--transform-origin, top left)",
		opacity: { default: 1, ":is([data-starting-style], [data-ending-style])": 0 },
		transform: {
			default: "none",
			":is([data-starting-style], [data-ending-style])": `scale(${motion.pop})`,
		},
		transitionProperty: "opacity, transform",
		transitionDuration: {
			default: motion.enter,
			":is([data-ending-style]:not([data-instant]))": motion.exit,
			":is([data-instant])": "0s",
		},
		transitionTimingFunction: motion.easeOut,
	},
	/**
	 * A row, card or item whose hover fill arrives at once and fades as the pointer leaves, over the
	 * theme's `motion.hover`. Moving down a list then leaves a short trail instead of a flicker.
	 */
	hoverFade: {
		transitionProperty: "background-color, border-color",
		transitionDuration: {
			default: motion.hover,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "0s" },
		},
		transitionTimingFunction: motion.ease,
	},
	/** The same for a menu or listbox item, whose highlight follows the pointer and the arrow keys. */
	highlightFade: {
		transitionProperty: "background-color",
		transitionDuration: { default: motion.hover, ":is([data-highlighted])": "0s" },
		transitionTimingFunction: motion.ease,
	},
})

const bands = stylex.create({
	shimmer: {
		position: "relative",
		overflow: "hidden",
		backgroundColor: color.hover,
		"::after": {
			...band,
			backgroundImage: `linear-gradient(90deg, transparent, ${color.selected}, transparent)`,
		},
	},
	sheen: {
		overflow: "hidden",
		"::after": {
			...band,
			backgroundImage: `linear-gradient(100deg, transparent 30%, ${tint.fgWash} 50%, transparent 70%)`,
		},
	},
})

// StyleX types a style with a condition inside a pseudo-element as no style at all, though stylex.attrs applies it
/** A placeholder bar that's loading: a light band crosses it. */
export const shimmer = bands.shimmer as unknown as Style
/** A faint band of light crossing whatever is under it; put it on an overlay that fills a loading box. */
export const sheen = bands.sheen as unknown as Style

// EnterNew has no styles of its own: it lives apart, so a chart that uses it ships none of these
export { EnterNew } from "./EnterNew.ts"
