import type { Html } from "effect/ui/html"
import { controlIn } from "@kira/board/Control"
import { inKey, pressOf, STATES } from "@kira/board/States"
import type { State } from "@kira/board/States"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { changesIn } from "./LayerStates.ts"
import type { Layer } from "./StageTypes.ts"

const NAMES = {
	placeholder: "Placeholder",
	checked: "Checked",
	hover: "Hover",
	focus: "Focus",
	pressed: "Pressed",
	disabled: "Disabled",
} as const satisfies Record<State, string>

/** What a frame may be, by its press style. */
const ACTS = [
	["", "A plain frame"],
	["button", "A button"],
	["disabled", "A disabled button"],
] as const

/**
 * How the layer looks while it is pointed at, focused, pressed or disabled: the state shown, which is
 * the one being styled, and what it changes. A frame says here whether it is a button.
 */
export const States = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		/** the state shown; undefined for the look the layer has at rest */
		readonly state: State | undefined
		/** the layer is a button or in one: only those take focus and can be disabled */
		readonly pressable: boolean
		readonly locked: boolean
		readonly to: {
			readonly stateShown: (state: State | null) => M
			readonly styled: (props: ReadonlyArray<string>, value: string) => M
		}
	},
) => {
	const { layer, state, locked, to } = options
	const disabled = locked ? "" : undefined
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	const offered = STATES.filter(
		(each) =>
			(each === "placeholder"
				? control !== undefined && "placeholder" in control
				: each === "checked"
					? control !== undefined && "checked" in control
					: options.pressable || control !== undefined || each === "hover" || each === "pressed") ||
			each === state ||
			changesIn(layer, each).length > 0,
	)
	const press = pressOf(layer) ?? ""
	const changed = state === undefined ? [] : changesIn(layer, state)
	return Section(
		h,
		"States",
		false,
		layer.kind === "frame" &&
			h.div.attrs(sx(styles.field, styles.wide)).children(
				InputGroup(
					h,
					{ quiet: true, start: "Acts as", style: styles.frame },
					Select(h, { size: "sm", style: styles.control })
						.key(`${layer.id}:press:${press}`)
						.attrs({ "aria-label": "Acts as", disabled })
						.on("change", ({ value }) => to.styled(["press"], value))
						.children(
							ACTS.map(([value, name]) =>
								h.option
									.key(value)
									.attrs({ value, selected: value === press ? "" : undefined })
									.children(name),
							),
						),
				),
			),
		h.div.attrs(sx(styles.field, styles.wide)).children(
			InputGroup(
				h,
				{ quiet: true, start: "Show", style: styles.frame },
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:state:${state ?? ""}`)
					.attrs({ "aria-label": "Show state" })
					.on("change", ({ value }) => to.stateShown(STATES.find((each) => each === value) ?? null))
					.children(
						h.option
							.key("")
							.attrs({ value: "", selected: state === undefined ? "" : undefined })
							.children("Default"),
						offered.map((each) =>
							h.option
								.key(each)
								.attrs({ value: each, selected: each === state ? "" : undefined })
								.children(NAMES[each]),
						),
					),
			),
		),
		state !== undefined &&
			changed.length === 0 &&
			h.p
				.attrs(sx(styles.holds, styles.wide))
				.children(
					`Nothing changes on ${NAMES[state].toLowerCase()} yet. A color, border, shadow or type you set now is for this state only.`,
				),
		...changed.map(([prop, value]) =>
			h.div
				.key(prop)
				.attrs(sx(styles.sidesHead, styles.wide))
				.children(
					h.span.attrs({ title: value, ...sx(styles.holds) }).children(`${prop}: ${value}`),
					!locked &&
						state !== undefined &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Reset ${prop} to default`,
								title: "Reset to default",
							})
							.on("click", to.styled([inKey({ state }, prop)], ""))
							.children("✕"),
				),
		),
	)
}
