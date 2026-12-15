import * as stylex from "@stylexjs/stylex"
import type { Style } from "./Sx.ts"
import { color, motion } from "./tokens.stylex.ts"

// The kit's loops, at the theme's speeds (motion.spin, pulse, blink, sweep). With reduced motion a
// spinner breathes in place, so the wait still shows; the rest hold still.
const turn = stylex.keyframes({ to: { rotate: "360deg" } })
const breathe = stylex.keyframes({ "0%, 100%": { opacity: 1 }, "50%": { opacity: 0.4 } })
const dip = stylex.keyframes({ "0%, 100%": { opacity: 1 }, "50%": { opacity: 0.35 } })
const blink = stylex.keyframes({ "0%, 49%": { opacity: 1 }, "50%, 100%": { opacity: 0 } })
const pass = stylex.keyframes({
	from: { backgroundPosition: "100% 0" },
	to: { backgroundPosition: "0% 0" },
})

const loops = stylex.create({
	spinning: {
		// an SVG part turns about its own middle, as a box does
		transformBox: "fill-box",
		transformOrigin: "center",
		animationName: { default: turn, "@media (prefers-reduced-motion: reduce)": breathe },
		animationDuration: {
			default: motion.spin,
			"@media (prefers-reduced-motion: reduce)": `calc(${motion.spin} * 2.5)`,
		},
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	pulsing: {
		animationName: { default: dip, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: motion.pulse,
		animationTimingFunction: motion.easeInOut,
		animationIterationCount: "infinite",
	},
	blinking: {
		animationName: { default: blink, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: motion.blink,
		animationIterationCount: "infinite",
	},
	textSweep: {
		color: { default: "transparent", "@media (prefers-reduced-motion: reduce)": color.muted },
		backgroundImage: `linear-gradient(90deg, ${color.faint} 0%, ${color.faint} 38%, ${color.fg} 50%, ${color.faint} 62%, ${color.faint} 100%)`,
		backgroundSize: "250% 100%",
		backgroundClip: "text",
		WebkitBackgroundClip: "text",
		animationName: { default: pass, "@media (prefers-reduced-motion: reduce)": "none" },
		animationDuration: motion.sweep,
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
})

/** Turns whatever it's on, such as a ring or an icon: the one spinner speed. */
export const spinning: Style = loops.spinning
/** A live dot or a working step: it dims and comes back. */
export const pulsing: Style = loops.pulsing
/** A text caret's blink. */
export const blinking: Style = loops.blinking
/** Words still being worked on: grey, with a band of light passing through them. */
export const textSweep: Style = loops.textSweep
