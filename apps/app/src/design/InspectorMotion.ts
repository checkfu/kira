import * as stylex from "@stylexjs/stylex"
import { inAStep, STEP_LIMIT } from "@kira/board/Motion"
import type { Motion, MotionSteps } from "@kira/board/Motion"
import { MOTION_PRESETS } from "@kira/board/MotionPresets"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input, InputGroup } from "../ui/uicontext/components/FormControls.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { typedStyles } from "./InspectorOther.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { NEW_MOTION, stepAdded } from "./Motions.ts"
import type { Layer } from "./StageTypes.ts"

// A layer's motion: which it plays and how, and the steps of it. The steps are the design's, so a
// change to them is for every layer that plays it.

const motion = stylex.create({
	steps: { display: "flex", flexDirection: "column", gap: 16 },
})

const without = (held: Readonly<Record<string, string>>, prop: string) =>
	Object.fromEntries(Object.entries(held).filter(([each]) => each !== prop))

export interface MotionTo<M> {
	/** the layer plays a motion: the design's, a preset's, or one made now */
	readonly motionUsed: (name: string) => M
	readonly motionSet: (name: string, steps: MotionSteps) => M
	/** the step at this place in the motion goes to the percent typed */
	readonly motionStepMoved: (name: string, index: number, to: string) => M
	readonly motionRenamed: (from: string, to: string) => M
	readonly motionPlayed: () => M
}

export const MotionFields = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** how many edits the page has turned away: a field shows again what is kept */
		readonly refusals: number
		readonly motions: ReadonlyArray<Omit<Motion, "deleted">>
		/** the motions it plays, by name */
		readonly played: ReadonlyArray<string>
		/** how it plays them, in the inspector's own fields */
		readonly fields: ReadonlyArray<View.Input<M, never>>
		readonly removed: M
		readonly to: MotionTo<M>
	},
) => {
	const { layer, locked, motions, played, refusals, to } = options
	const mine = motions.filter(({ name }) => !MOTION_PRESETS.some((each) => each.name === name))
	const menu = Menu(h, {
		key: `${layer.id}:motion`,
		props: {
			label: played.length === 0 ? "Add animation" : "Change motion",
			iconOnly: true,
			icon: "plus",
			emphasis: "ghost",
			size: "sm",
			align: "end",
			entries: [
				...MOTION_PRESETS.map(({ name, label }) => ({ _tag: "Item" as const, value: name, label })),
				{ _tag: "Separator" as const },
				...mine.map(({ name }) => ({ _tag: "Item" as const, value: name, label: name })),
				{ _tag: "Item" as const, value: NEW_MOTION, label: "New motion" },
			],
		},
		onEmit: only({ RequestedPick: ({ value }) => to.motionUsed(value) }),
	})
	if (played.length === 0) {
		return Section(h, "Animation", !locked && menu)
	}
	const steps = ({ name, steps: held }: Omit<Motion, "deleted">) => {
		const set = (next: MotionSteps) => to.motionSet(name, next)
		const styled = (index: number, next: Readonly<Record<string, string>>) =>
			set(held.map((step, each) => (each === index ? { ...step, styles: next } : step)))
		return h.div
			.key(`steps:${name}`)
			.attrs({
				role: "group",
				"aria-label": `Steps of ${name}`,
				...sx(motion.steps, styles.wide),
			})
			.children(
				InputGroup(
					h,
					{ quiet: true, start: "Name", style: styles.frame },
					Input(h, { size: "sm", style: styles.control })
						.key(`name:${name}:${refusals}`)
						.attrs({
							"aria-label": "Motion name",
							value: name,
							disabled: locked ? "" : undefined,
							spellcheck: "false",
						})
						.on("change", ({ value }) => to.motionRenamed(name, value.trim())),
				),
				...held.map((step, index) =>
					h.div
						.key(`step:${step.at}`)
						.attrs({ role: "group", "aria-label": `Step at ${step.at}%`, ...sx(styles.stacked) })
						.children(
							h.div.attrs(sx(styles.tinted)).children(
								InputGroup(
									h,
									{ quiet: true, start: "At", end: "%", style: styles.frame },
									Input(h, { size: "sm", style: styles.control })
										.key(`at:${step.at}:${refusals}`)
										.attrs({
											"aria-label": `Step ${index + 1} at`,
											value: String(step.at),
											inputmode: "decimal",
											disabled: locked ? "" : undefined,
										})
										.on("change", ({ value }) => to.motionStepMoved(name, index, value)),
								),
								!locked &&
									held.length > 1 &&
									IconButton(h, {
										label: `Remove step at ${step.at}%`,
										icon: "minus",
										on: set(held.filter((_, each) => each !== index)),
									}),
							),
							...Object.entries(step.styles).map(([prop, value]) =>
								h.div
									.key(prop)
									.attrs({ title: prop, ...sx(styles.tinted) })
									.children(
										InputGroup(
											h,
											{ quiet: true, start: prop, style: styles.frame },
											Input(h, { size: "sm", style: styles.control })
												.key(`${step.at}:${prop}:${value}:${refusals}`)
												.attrs({
													"aria-label": `${prop} at ${step.at}%`,
													value,
													disabled: locked ? "" : undefined,
													spellcheck: "false",
												})
												.on("change", ({ value: typed }) =>
													typed.trim() === ""
														? styled(index, without(step.styles, prop))
														: styled(index, { ...step.styles, [prop]: typed.trim() }),
												),
										),
										!locked &&
											IconButton(h, {
												label: `Remove ${prop} at ${step.at}%`,
												icon: "minus",
												on: styled(index, without(step.styles, prop)),
											}),
									),
							),
							!locked &&
								InputGroup(
									h,
									{ quiet: true, style: styles.frame },
									Input(h, { size: "sm", style: styles.control })
										.key(`add:${step.at}:${Object.keys(step.styles).join()}`)
										.attrs({
											"aria-label": `Add a style at ${step.at}%`,
											placeholder: "Add a style, as opacity: 0",
											spellcheck: "false",
											autocomplete: "off",
										})
										.on("change", ({ value }) =>
											styled(index, { ...step.styles, ...Object.fromEntries(typedStyles(value)) }),
										),
								),
						),
				),
				!locked &&
					held.length < STEP_LIMIT &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", set(stepAdded(held)))
						.children("Add a step"),
			)
	}
	return Section(
		h,
		"Animation",
		h.div
			.attrs(sx(styles.tinted))
			.children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ title: "Plays it once where it stands" })
					.on("click", to.motionPlayed())
					.children("Play"),
				!locked && menu,
				!locked && IconButton(h, { label: "Remove animation", icon: "minus", on: options.removed }),
			),
		...options.fields,
		...motions.filter(({ name }) => played.includes(name)).map(steps),
	)
}

/** Why a step can't hold a style, when it can't. */
export const refusedStep = (steps: MotionSteps): string | undefined => {
	const said = steps.flatMap(({ styles: held }) => Object.entries(held))
	if (said.some(([, value]) => value === "")) {
		return "Write a style as its name and its value, as opacity: 0."
	}
	const wrong = said.find(([prop]) => !inAStep(prop))
	return wrong === undefined ? undefined : `A step of a motion can't change ${wrong[0]}.`
}
