import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import {
	Persona,
	PersonaColor,
	personaColors,
	personaFor,
	PersonaShape,
	personaShapes,
	PersonaState,
	personaWords,
} from "./domain/Persona.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, motion } from "./tokens.stylex.ts"
import { personaColor } from "./persona.stylex.ts"

// Persona Avatar: an agent's face. A flat shape in a saturated color with two white eyes: simple enough
// to read at 16px, varied enough that a list of a dozen agents is scannable by face alone. Variety
// comes from the shape and the color, never from detail.
//
// The face also says what the agent is doing, so a list needs no "Working…" text:
//   idle      a blink every few seconds
//   thinking  the eyes glance side to side
//   working   a small bob
//   waiting   an orange dot that breathes: it needs you
//   blocked   a red dot: it can't go on
//   done      still
// Under reduced motion the face holds still; the dots stay, and the waiting dot only fades.
//
//   PersonaAvatar(h, { persona: { shape: "drop", color: "blue" }, size: "md", state: "working" })

export {
	Persona,
	PersonaColor,
	personaColors,
	personaFor,
	PersonaShape,
	personaShapes,
	PersonaState,
	personaWords,
}

const blink = stylex.keyframes({
	"0%, 92%, 100%": { transform: "scaleY(1)" },
	"95%": { transform: "scaleY(0.12)" },
})
const glance = stylex.keyframes({
	"0%, 20%": { transform: "translateX(-1.6px)" },
	"50%, 70%": { transform: "translateX(1.6px)" },
	"100%": { transform: "translateX(-1.6px)" },
})
const bob = stylex.keyframes({
	from: { transform: "translateY(1px)" },
	to: { transform: "translateY(-2px)" },
})
const breathe = stylex.keyframes({ "0%, 100%": { opacity: 1 }, "50%": { opacity: 0.6 } })

// paced from the theme's pulse, so a calmer theme slows the face with everything else
const still = "@media (prefers-reduced-motion: reduce)"

const styles = stylex.create({
	root: { display: "inline-block", flexShrink: 0, verticalAlign: "middle", overflow: "visible" },
	xs: { width: 16, height: 16 },
	sm: { width: 20, height: 20 },
	md: { width: 32, height: 32 },
	lg: { width: 44, height: 44 },
	xl: { width: 96, height: 96 },
	body: { transformBox: "fill-box", transformOrigin: "center" },
	eyes: { fill: personaColor.eye, transformBox: "fill-box", transformOrigin: "center" },
	idle: {
		animationName: { default: blink, [still]: "none" },
		animationDuration: `calc(${motion.pulse} * 3.25)`,
		animationIterationCount: "infinite",
		animationTimingFunction: "linear",
	},
	thinking: {
		animationName: { default: glance, [still]: "none" },
		animationDuration: `calc(${motion.pulse} * 1.5)`,
		animationIterationCount: "infinite",
		animationTimingFunction: motion.easeInOut,
	},
	working: {
		animationName: { default: bob, [still]: "none" },
		animationDuration: `calc(${motion.pulse} * 0.375)`,
		animationDirection: "alternate",
		animationIterationCount: "infinite",
		animationTimingFunction: motion.easeInOut,
	},
	dot: { stroke: color.panel, strokeWidth: 3 },
	waiting: {
		// a signal, not text: bright orange reads at a glance on any face
		fill: personaColor.orange,
		// eslint-disable-next-line no-restricted-syntax -- the one motion reduced motion keeps: a slow fade, so a waiting persona still reads as waiting
		animationName: breathe,
		animationDuration: `calc(${motion.pulse} * 1.25)`,
		animationIterationCount: "infinite",
		animationTimingFunction: motion.easeInOut,
	},
	blocked: { fill: color.danger },
	// put aside by its person: faded and still
	paused: { opacity: 0.45 },
	// what says it's at work where motion is reduced, in place of the bob
	atWork: { fill: personaColor.blue, display: { default: "none", [still]: "inline" } },
	brown: { color: personaColor.brown },
	red: { color: personaColor.red },
	orange: { color: personaColor.orange },
	amber: { color: personaColor.amber },
	green: { color: personaColor.green },
	teal: { color: personaColor.teal },
	blue: { color: personaColor.blue },
	purple: { color: personaColor.purple },
	pink: { color: personaColor.pink },
	gray: { color: personaColor.gray },
})

/** Where each shape's eyes sit: the middle of the pair, on a 48-unit square. */
const eyeAt: Record<PersonaShape, readonly [number, number]> = {
	circle: [26, 21],
	blob: [26, 23],
	square: [26, 21],
	pill: [26, 23],
	triangle: [25, 31],
	hexagon: [26, 23],
	cloud: [26, 26],
	drop: [25, 31],
}

const Shape = <M>(h: Html.H<M>, shape: PersonaShape) => {
	const fill = { fill: "currentColor" }
	switch (shape) {
		case "circle":
			return h.circle.attrs({ cx: "24", cy: "24", r: "21", ...fill })
		case "blob":
			return h.path.attrs({ d: "M24 7c12 0 21 7 21 17s-9 18-21 18S3 35 3 25 12 7 24 7Z", ...fill })
		case "square":
			return h.rect.attrs({ x: "4", y: "4", width: "40", height: "40", rx: "12", ...fill })
		case "pill":
			return h.rect.attrs({ x: "2", y: "11", width: "44", height: "26", rx: "13", ...fill })
		case "triangle":
			return h.path.attrs({
				d: "M24 7 42 40H6Z",
				...fill,
				stroke: "currentColor",
				"stroke-width": "6",
				"stroke-linejoin": "round",
			})
		case "hexagon":
			return h.path.attrs({
				d: "M24 4 41.3 14v20L24 44 6.7 34V14Z",
				...fill,
				stroke: "currentColor",
				"stroke-width": "4",
				"stroke-linejoin": "round",
			})
		case "cloud":
			return h.path.attrs({
				d: "M14 41a10 10 0 0 1-2.6-19.7A12.5 12.5 0 0 1 35.8 18 11.5 11.5 0 0 1 35 41Z",
				...fill,
			})
		case "drop":
			return h.path.attrs({ d: "M24 3s17 17.5 17 27a17 17 0 0 1-34 0C7 20.5 24 3 24 3Z", ...fill })
	}
}

export interface PersonaAvatarOptions {
	readonly persona: Persona
	/** 16, 20, 32, 44 or 96 pixels; `md` (32) by default */
	readonly size?: "xs" | "sm" | "md" | "lg" | "xl" | undefined
	/** what it's doing, shown as motion and a dot; idle by default */
	readonly state?: PersonaState | undefined
	/** a name for screen readers; decorative (hidden) when the agent's name sits beside it */
	readonly label?: string | undefined
	readonly style?: Style | undefined
}

/** An agent's face: its shape and color, with eyes, moving with what it's doing. */
export const PersonaAvatar = <M>(h: Html.H<M>, options: PersonaAvatarOptions) => {
	const { persona } = options
	const state = options.state ?? "idle"
	const [x, y] = eyeAt[persona.shape]
	const eye = (dx: number) =>
		h.ellipse.attrs({
			cx: String(x + dx),
			cy: String(y),
			rx: "2.7",
			ry: "4.6",
			transform: `rotate(14 ${x + dx} ${y})`,
		})
	return h.svg
		.attrs({
			viewBox: "0 0 48 48",
			...(options.label === undefined
				? { "aria-hidden": "true" }
				: { role: "img", "aria-label": options.label }),
			"data-state": state,
			...sx(
				styles.root,
				styles[options.size ?? "md"],
				styles[persona.color],
				state === "paused" && styles.paused,
				options.style,
			),
		})
		.children(
			h.g
				.attrs(sx(styles.body, state === "working" && styles.working))
				.children(
					Shape(h, persona.shape),
					h.g
						.attrs(
							sx(
								styles.eyes,
								state === "idle" && styles.idle,
								state === "thinking" && styles.thinking,
							),
						)
						.children(eye(-5), eye(5)),
				),
			state === "working" &&
				h.circle.attrs({
					cx: "40",
					cy: "8",
					r: "7",
					"data-still-mark": "",
					...sx(styles.dot, styles.atWork),
				}),
			(state === "waiting" || state === "blocked") &&
				h.circle.attrs({
					cx: "40",
					cy: "8",
					r: "7",
					...sx(styles.dot, state === "waiting" ? styles.waiting : styles.blocked),
				}),
		)
}
