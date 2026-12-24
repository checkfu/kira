import type { CanvasChange, CanvasEdited } from "@kira/board/Designs"
import { motionsNamed, MotionStep } from "@kira/board/Motion"
import type { MotionSteps } from "@kira/board/Motion"
import { MOTION_PRESETS } from "@kira/board/MotionPresets"
import { readKey } from "@kira/board/States"
import { resolved } from "@kira/board/TokenKinds"
import type { Tokened } from "@kira/board/TokenKinds"
import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { nextToken } from "./Layers.ts"
import { ANIMATION } from "./Owned.ts"

// The design's motions as its page changes them, and one played once where its layer stands: the
// canvas is still otherwise (Stage.ts), so what is on it can be measured and carried.

type Change = typeof CanvasChange.Type
type Motions = CanvasEdited["motions"]

/** What the menu that gives a layer a motion calls one that is not there yet. */
export const NEW_MOTION = "+"

/** What a motion is made with when no preset is asked for. */
const FIRST_STEPS: MotionSteps = [
	{ at: 0, styles: { opacity: "0" } },
	{ at: 100, styles: { opacity: "1" } },
]

/** What a layer needs to play a motion, and the motion itself where the design has none so named. */
export const motionUsed = (
	motions: Motions,
	wanted: string,
	/** the layer plays one already: another of the design's is played as that was */
	playing: boolean,
) => {
	const preset = MOTION_PRESETS.find((each) => each.name === wanted)
	const name = wanted === NEW_MOTION ? nextToken(motions, "motion") : wanted
	return {
		motion: motions.some((each) => each.name === name)
			? []
			: ([
					{ _tag: "SetMotion", motion: name, steps: preset?.steps ?? FIRST_STEPS },
				] satisfies ReadonlyArray<Change>),
		styles:
			preset === undefined
				? [["animation-name", name], ...(playing ? [] : [["animation-duration", "300ms"] as const])]
				: // a preset is played its own way: nothing of how the last one was stays
					[
						...ANIMATION.map((prop) => [prop, ""] as const),
						["animation-name", name],
						...preset.plays,
					],
	}
}

/** A motion under another name, every layer that played it playing that. */
export const motionRenamed = (
	canvas: Pick<CanvasEdited, "motions" | "layers">,
	from: string,
	to: string,
): ReadonlyArray<Change> => {
	const motion = canvas.motions.find((each) => each.name === from)
	const renamed = (styles: Readonly<Record<string, string>>) =>
		Object.entries(styles).flatMap(([prop, value]) =>
			readKey(prop).prop === "animation-name" && motionsNamed(value).includes(from)
				? [
						{
							prop,
							value: motionsNamed(value)
								.map((name) => (name === from ? to : name))
								.join(", "),
						},
					]
				: [],
		)
	return motion === undefined
		? []
		: [
				{ _tag: "SetMotion", motion: to, steps: motion.steps },
				...canvas.layers.flatMap((layer) =>
					layer.deleted
						? []
						: [
								...renamed(layer.styles).map((said) => ({
									_tag: "SetStyle" as const,
									layer: layer.id,
									...said,
								})),
								...Object.entries(layer.parts ?? {}).flatMap(([part, change]) =>
									renamed(change.styles ?? {}).map((said) => ({
										_tag: "SetPartStyle" as const,
										layer: layer.id,
										part,
										...said,
									})),
								),
							],
				),
				{ _tag: "SetMotion", motion: from, steps: null },
			]
}

/** The steps with one more, in the middle of the widest gap. */
export const stepAdded = (steps: MotionSteps): MotionSteps => {
	const ends = [
		...(steps[0]?.at === 0 ? [] : [0]),
		...steps.map(({ at }) => at),
		...(steps.at(-1)?.at === 100 ? [] : [100]),
	]
	const gaps = ends.slice(1).map((end, index) => ({ from: ends[index] ?? 0, end }))
	const widest = gaps.reduce((one, other) =>
		other.end - other.from > one.end - one.from ? other : one,
	)
	const middle = Math.round((widest.from + widest.end) / 2)
	// at an end the motion says nothing of, the step is there
	const at = steps[0]?.at !== 0 ? 0 : steps.at(-1)?.at === 100 ? middle : 100
	return steps.some((step) => step.at === at) ? steps : inOrder([...steps, { at, styles: {} }])
}

/** A step moved to the percent typed, or why it can't be. */
export const stepMoved = (
	steps: MotionSteps,
	index: number,
	typed: string,
): MotionSteps | string => {
	const to = Number.parseFloat(typed)
	if (!Number.isFinite(to)) {
		return "Write where the step is as a percent, 0 to 100."
	}
	const at = Math.min(100, Math.max(0, to))
	return steps.some((step, each) => each !== index && step.at === at)
		? `There is a step at ${at}% already.`
		: inOrder(steps.map((step, each) => (each === index ? { ...step, at } : step)))
}

const inOrder = (steps: MotionSteps): MotionSteps =>
	steps.toSorted((one, other) => one.at - other.at)

/** The lists an animation's properties are, each value where its name is. */
const listed = (value: string | undefined) =>
	(value ?? "").split(/,(?![^(]*\))/u).flatMap((each) => (each.trim() === "" ? [] : [each.trim()]))

/** A time in milliseconds; undefined for what is worked out where it is drawn. */
const milliseconds = (value: string): number | undefined => {
	const read = /^([-+]?[0-9.]+)(ms|s)$/iu.exec(value)
	return read === null ? undefined : Number(read[1]) * (read[2]?.toLowerCase() === "s" ? 1000 : 1)
}

export const Playing = Schema.Struct({
	steps: Schema.Array(MotionStep),
	easing: Schema.String,
	duration: Schema.Finite,
	delay: Schema.Finite,
	direction: Schema.Literals(["normal", "reverse", "alternate", "alternate-reverse"]),
	fill: Schema.Literals(["none", "forwards", "backwards", "both"]),
})
export type Playing = typeof Playing.Type

/** What a layer with these styles plays, once through, with its tokens written out. */
export const playingOf = (
	styles: Readonly<Record<string, string>>,
	motions: Motions,
	tokens: ReadonlyArray<Tokened>,
): ReadonlyArray<Playing> => {
	const said = (prop: string, index: number) => {
		const all = listed(resolved(styles[`animation-${prop}`] ?? "", tokens))
		return all[index % Math.max(1, all.length)]
	}
	return listed(styles["animation-name"]).flatMap((name, index) => {
		const motion = motions.find((each) => each.name === name)
		return motion === undefined
			? []
			: [
					{
						steps: motion.steps,
						easing: said("timing-function", index) ?? "ease",
						duration: milliseconds(said("duration", index) ?? "0s") ?? 300,
						delay: milliseconds(said("delay", index) ?? "0s") ?? 0,
						direction:
							Playing.fields.direction.literals.find((each) => each === said("direction", index)) ??
							"normal",
						fill:
							Playing.fields.fill.literals.find((each) => each === said("fill-mode", index)) ??
							"none",
					},
				]
	})
}

/** A property as a keyframe of the browser's names it. */
const inScript = (prop: string) =>
	prop.replace(/^-/u, "").replaceAll(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase())

/** The easing is each step's own, as CSS has it: from one step to the next, and not over them all. */
export const framesOf = ({ steps, easing }: Playing) => {
	const whole = [
		...(steps[0]?.at === 0 ? [] : [{ at: 0, styles: {} }]),
		...steps,
		...(steps.at(-1)?.at === 100 ? [] : [{ at: 100, styles: {} }]),
	]
	return whole.map(({ at, styles }) => ({
		offset: at / 100,
		easing,
		...Object.fromEntries(Object.entries(styles).map(([prop, value]) => [inScript(prop), value])),
	}))
}

const LESS_MOTION = "Your computer asks for less motion, so nothing is played."

/** Plays a layer's motions once where it stands; answers why not, when it can't. */
export const PlayMotion = AppCommand.make(
	"design/PlayMotion",
	{ args: { layer: Schema.String, playing: Schema.Array(Playing) } },
	({ layer, playing }) =>
		Effect.sync(() => {
			// a page being tested has no document to play in
			if (typeof document === "undefined") {
				return null
			}
			if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				return LESS_MOTION
			}
			const drawn = document.querySelector(
				`[data-plane] [data-kind][data-layer="${CSS.escape(layer)}"]`,
			)
			// pressed again it starts again
			for (const each of drawn?.getAnimations() ?? []) {
				each.cancel()
			}
			for (const each of playing) {
				const { duration, delay, direction, fill } = each
				const run = drawn?.animate(framesOf(each), { duration, delay, direction, fill })
				// what it ends as is for the layer's own styles to say
				run?.addEventListener("finish", () => run.cancel())
			}
			return null
		}),
)
