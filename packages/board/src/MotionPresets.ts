import type { MotionSteps } from "./Motion.ts"

// Motions to start from. One is written into a design as a motion of its own the first time a layer
// plays it, and from then on is the design's to change.

interface Preset {
	/** what the design calls it */
	readonly name: string
	readonly label: string
	readonly steps: MotionSteps
	/** how a layer plays it at first; what is not said is as CSS has it */
	readonly plays: ReadonlyArray<readonly [prop: string, value: string]>
}

const once = (duration: string) =>
	[
		["animation-duration", duration],
		["animation-timing-function", "ease-out"],
		["animation-fill-mode", "both"],
	] as const

export const MOTION_PRESETS: ReadonlyArray<Preset> = [
	{
		name: "fade-in",
		label: "Fade in",
		steps: [{ at: 0, styles: { opacity: "0" } }],
		plays: once("300ms"),
	},
	{
		name: "slide-up",
		label: "Slide up",
		steps: [{ at: 0, styles: { opacity: "0", translate: "0 16px" } }],
		plays: once("300ms"),
	},
	{
		name: "scale-in",
		label: "Scale in",
		steps: [{ at: 0, styles: { opacity: "0", scale: "0.9" } }],
		plays: once("200ms"),
	},
	{
		name: "pulse",
		label: "Pulse",
		steps: [{ at: 50, styles: { opacity: "0.5" } }],
		plays: [
			["animation-duration", "2s"],
			["animation-timing-function", "ease-in-out"],
			["animation-iteration-count", "infinite"],
		],
	},
	{
		name: "spin",
		label: "Spin",
		steps: [{ at: 100, styles: { rotate: "360deg" } }],
		plays: [
			["animation-duration", "1s"],
			["animation-timing-function", "linear"],
			["animation-iteration-count", "infinite"],
		],
	},
	{
		name: "shake",
		label: "Shake",
		steps: [
			{ at: 20, styles: { translate: "-6px 0" } },
			{ at: 40, styles: { translate: "6px 0" } },
			{ at: 60, styles: { translate: "-4px 0" } },
			{ at: 80, styles: { translate: "4px 0" } },
		],
		plays: [["animation-duration", "400ms"]],
	},
]
