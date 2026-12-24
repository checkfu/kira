import { controlIn, controlText, FIELD_TYPES, FIRST_CONTROLS } from "@kira/board/Control"
import type { Control } from "@kira/board/Control"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Input, InputGroup, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { InspectorList } from "./InspectorList.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { carried } from "./InspectorShader.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./StageTypes.ts"

// A control layer's section of the inspector: what it holds before anyone touches it. Every change
// writes the whole of its settings, which are the layer's content.

const LONGEST = 200

type Of<T extends Control["_tag"]> = Extract<Control, { _tag: T }>

const TYPES = {
	text: "Text",
	email: "Email",
	password: "Password",
	number: "Number",
	search: "Search",
} as const satisfies Record<Of<"Field">["type"], string>

/** A name no other option has: as it was said, or with the first number that makes it one. */
export const optionNamed = (others: ReadonlyArray<string>, said: string): string => {
	const name = said.slice(0, LONGEST - 4)
	return (
		[name, ...others.map((_, at) => `${name} ${at + 2}`)].find((each) => !others.includes(each)) ??
		`${name} ${others.length + 2}`
	)
}

/** A slider's ends and value with one of them set, the others moved just as far as they must be. */
export const ranged = (
	range: Pick<Of<"Range">, "min" | "max" | "value">,
	set: "min" | "max" | "value",
	to: number,
): Pick<Of<"Range">, "min" | "max" | "value"> => {
	const min = set === "min" ? to : set === "max" ? Math.min(range.min, to - 1) : range.min
	const max = set === "max" ? to : Math.max(range.max, min + 1)
	const value = set === "value" ? to : range.value
	return { min, max, value: Math.min(max, Math.max(min, value)) }
}

export const ControlFields = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** the words being typed for the layer, kept by the page until they are written */
		readonly typing: { readonly layer: string; readonly words: string } | null
		/** the field for a color of it */
		readonly tint: (label: string, props: ReadonlyArray<string>) => View.Input<M, never>
		readonly to: {
			readonly contentSet: (content: string, live: boolean) => M
			readonly typed: (words: string) => M
		}
	},
) => {
	const { layer, locked, typing, to } = options
	const control = controlIn(layer.content)
	if (control === undefined) {
		return false
	}
	const set = (next: Control) => to.contentSet(controlText(next), false)
	const disabled = locked ? "" : undefined
	const words = (label: string, value: string, changed: (value: string) => Control, wide = true) =>
		h.label
			.key(label)
			.attrs(sx(styles.field, wide && styles.wide))
			.children(
				InputGroup(
					h,
					{ quiet: true, start: label, style: styles.frame },
					Input(h, { size: "sm", style: styles.control })
						.key(`${layer.id}:${label}:${value}`)
						.attrs({ value, "aria-label": label, disabled, maxlength: String(LONGEST) })
						.on("change", ({ value: said }) => set(changed(said))),
				),
			)
	const picked = (
		label: string,
		value: string,
		all: ReadonlyArray<readonly [value: string, name: string]>,
		changed: (value: string) => Control | undefined,
	) =>
		h.div
			.key(label)
			.attrs(sx(styles.field, styles.wide))
			.children(
				InputGroup(
					h,
					{ quiet: true, start: label, style: styles.frame },
					Select(h, { size: "sm", style: styles.control })
						.key(`${layer.id}:${label}:${value}:${all.length}`)
						.attrs({ "aria-label": label, disabled })
						.on("change", ({ value: said }) => {
							const next = changed(said)
							return next === undefined ? undefined : set(next)
						})
						.children(
							all.map(([each, name]) =>
								h.option
									.key(each)
									.attrs({ value: each, selected: each === value ? "" : undefined })
									.children(name),
							),
						),
				),
			)
	const switched = (label: string, on: boolean, next: Control) =>
		h.div
			.key(label)
			.attrs(sx(styles.wide))
			.children(
				Switch(h, {
					key: `${layer.id}:${label}`,
					checked: on,
					disabled: locked,
					size: "sm",
					label,
					onToggle: () => set(next),
				}),
			)
	const checked = (of: Of<"Check" | "Radio" | "Switch">) =>
		switched("Checked", of.checked, { ...of, checked: !of.checked })
	const number = (label: string, of: Of<"Range">, part: "min" | "max" | "value") =>
		words(
			label,
			String(of[part]),
			(said) => {
				const read = Number.parseFloat(said)
				return Number.isFinite(read) ? { ...of, ...ranged(of, part, read) } : of
			},
			false,
		)
	const holds = (): ReadonlyArray<View.Content<M>> => {
		switch (control._tag) {
			case "Field":
				return [
					picked(
						"Type",
						control.type,
						FIELD_TYPES.map((type) => [type, TYPES[type]] as const),
						(said) => {
							const type = FIELD_TYPES.find((each) => each === said)
							return type === undefined ? undefined : { ...control, type }
						},
					),
					words("Placeholder", control.placeholder, (placeholder) => ({ ...control, placeholder })),
					words("Value", control.value, (value) => ({ ...control, value })),
				]
			case "Area":
				return [
					words("Placeholder", control.placeholder, (placeholder) => ({ ...control, placeholder })),
					h.label
						.key("value")
						.attrs(sx(styles.field, styles.wide))
						.children(
							"Value",
							Textarea(h, { style: styles.control })
								.key(`${layer.id}:value:${control.value}`)
								.attrs({ rows: "3", disabled, maxlength: "2000" })
								.value(typing?.layer === layer.id ? typing.words : control.value)
								.on("input", ({ value }) => to.typed(value))
								.on("change", ({ value }) => set({ ...control, value })),
						),
				]
			case "Check":
			case "Switch":
				return [checked(control)]
			case "Radio":
				return [words("Group", control.group, (group) => ({ ...control, group })), checked(control)]
			case "Select": {
				const all = control.options
				return [
					picked(
						"Value",
						control.value,
						all.map((each) => [each, each] as const),
						(value) => ({ ...control, value }),
					),
					InspectorList(h, {
						label: "Options",
						locked,
						moved: (from, place) => set({ ...control, options: carried(all, from, place) }),
						rows: all.map((option, index) => {
							const others = all.filter((_, at) => at !== index)
							const name = `Option ${index + 1}`
							return {
								index,
								name,
								hidden: false,
								cells: [
									Input(h, { size: "sm", style: styles.control })
										.key(`${layer.id}:${name}:${option}`)
										.attrs({
											value: option,
											"aria-label": name,
											disabled,
											maxlength: String(LONGEST),
										})
										.on("change", ({ value }) => {
											const said = optionNamed(others, value)
											return set({
												...control,
												options: all.map((each, at) => (at === index ? said : each)),
												value: control.value === option ? said : control.value,
											})
										}),
								],
								under: undefined,
								hid: undefined,
								removed:
									others.length === 0
										? undefined
										: set({
												...control,
												options: others,
												value: control.value === option ? (others[0] ?? "") : control.value,
											}),
							}
						}),
					}),
				]
			}
			case "Range":
				return [
					number("Least", control, "min"),
					number("Most", control, "max"),
					number("Value", control, "value"),
				]
		}
	}
	return Section(
		h,
		FIRST_CONTROLS[control._tag].name,
		control._tag === "Select" &&
			!locked &&
			control.options.length < 100 &&
			IconButton(h, {
				label: "Add option",
				icon: "plus",
				on: set({
					...control,
					options: [...control.options, optionNamed(control.options, "Option")],
				}),
			}),
		...holds(),
		switched("Disabled", control.disabled, { ...control, disabled: !control.disabled }),
		// the browser's own part of it: the tick, the slider's track, or the mark where one types
		"placeholder" in control
			? options.tint("Caret", ["caret-color"])
			: (control._tag === "Check" || control._tag === "Radio" || control._tag === "Range") &&
					options.tint("Accent", ["accent-color"]),
	)
}
