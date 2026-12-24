import { Schema } from "effect"

// A design's motions: keyframes by name, which its layers play with `animation-name`. Each is
// ordered steps of plain styles, as CSS has them, so what plays in a design is what ships.

/** What a layer looks like part of the way through a motion. */
export const MotionStep = Schema.Struct({
	/** how far through, in percent: 0 to 100 */
	at: Schema.Finite,
	styles: Schema.Record(Schema.String, Schema.String),
})
export type MotionStep = typeof MotionStep.Type
export type MotionSteps = ReadonlyArray<MotionStep>

/** A motion of the design. A deleted one stays, marked, as a token does. */
export interface Motion {
	readonly name: string
	readonly steps: MotionSteps
	readonly deleted: boolean
}

/** The most motions a design has, and the most steps one has. */
export const MOTION_LIMIT = 100
export const STEP_LIMIT = 32

/** The words `animation-name` has a meaning of its own for: no motion is called one. */
const NOT_A_NAME = new Set([
	"none",
	"initial",
	"inherit",
	"unset",
	"revert",
	"revert-layer",
	"default",
])
export const isMotionName = (name: string): boolean =>
	/^[a-z][a-z0-9-]{0,39}$/u.test(name) && !NOT_A_NAME.has(name)

/** The motions an `animation-name` plays: none of "none". */
export const motionsNamed = (value: string | undefined): ReadonlyArray<string> =>
	(value ?? "").split(",").flatMap((each) => {
		const name = each.trim()
		return name === "" || name === "none" ? [] : [name]
	})

/** What a step can't change: how a layer moves, is placed or is pressed, which no keyframe eases. */
const NOT_IN_A_STEP = /^(?:(?:transition|animation)-.*|press|mode|color-scheme|position|display)$/u
export const inAStep = (prop: string): boolean => !prop.includes(":") && !NOT_IN_A_STEP.test(prop)

export const sameSteps = (one: MotionSteps | null, other: MotionSteps | null): boolean =>
	one === null || other === null
		? one === other
		: one.length === other.length &&
			one.every((step, index) => {
				const its = other[index]
				const props = Object.keys(step.styles)
				return (
					its?.at === step.at &&
					props.length === Object.keys(its.styles).length &&
					props.every((prop) => step.styles[prop] === its.styles[prop])
				)
			})

/** A motion as the rule that plays it. */
export const keyframes = ({ name, steps }: Pick<Motion, "name" | "steps">): string =>
	[
		`@keyframes ${name} {`,
		...steps.map(({ at, styles }) => {
			const said = Object.entries(styles).map(([prop, value]) => `${prop}: ${value};`)
			return `  ${at}% { ${said.join(" ")} }`
		}),
		"}",
	].join("\n")

/** The motions these styles play, each once, in the order they are first named. */
export const motionsIn = (
	styles: Iterable<Iterable<readonly [string, string]>>,
	motions: ReadonlyMap<string, Motion>,
): ReadonlyArray<Motion> => {
	const used = new Set<Motion>()
	for (const each of styles) {
		for (const [prop, value] of each) {
			if (prop.endsWith("animation-name")) {
				for (const name of motionsNamed(value)) {
					const motion = motions.get(name)
					if (motion !== undefined && !motion.deleted) {
						used.add(motion)
					}
				}
			}
		}
	}
	return [...used]
}
