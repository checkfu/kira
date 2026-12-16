import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { CONSTRAINTS, constraintOf, readOffset } from "./Constraints.ts"
import type { Axis, Constraint } from "./Constraints.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./StageTypes.ts"

// Where a layer at an absolute position is, and what it keeps to when its frame changes size, each
// way: the offsets shown are the ones it is placed by, so a layer kept to the right has its right.

const AXES = {
	x: {
		label: "Horizontal constraint",
		words: {
			start: "Left",
			end: "Right",
			inset: "Left and right",
			center: "Center",
			stretch: "Stretch",
		},
		near: ["X", "left"],
		far: ["Right", "right"],
		both: ["Left", "left"],
		middle: ["From center", "Across from the center"],
	},
	y: {
		label: "Vertical constraint",
		words: {
			start: "Top",
			end: "Bottom",
			inset: "Top and bottom",
			center: "Center",
			stretch: "Stretch",
		},
		near: ["Y", "top"],
		far: ["Bottom", "bottom"],
		both: ["Top", "top"],
		middle: ["From center", "Down from the center"],
	},
} as const

const SAYS = {
	start: "Stays as far from this edge of its frame.",
	end: "Stays as far from this edge of its frame.",
	inset: "Stays as far from both edges, and grows with its frame.",
	center: "Stays as far from the middle of its frame.",
	stretch: "Keeps its share of its frame, in percent.",
} as const

export const Constraints = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** the panel's own field over some properties */
		readonly field: (
			label: string,
			props: ReadonlyArray<string>,
			how?: { readonly named?: string },
		) => View.Content<M>
		readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
		readonly constrained: (axis: Axis, as: Constraint) => M
		/** whether its frame can be kept to: a frame on the page has none */
		readonly framed: boolean
	},
): View.Children<M, never> => {
	const { layer, locked, field } = options
	const offsets = (axis: Axis): View.Children<M, never> => {
		const { near, far, both, middle } = AXES[axis]
		switch (constraintOf(layer.styles, axis)) {
			case "start":
				return [field(near[0], [near[1]])]
			case "end":
				return [field(far[0], [far[1]])]
			case "inset":
			case "stretch":
				return [field(both[0], [both[1]]), field(far[0], [far[1]])]
			case "center": {
				const px = readOffset(layer.styles[near[1]])?.px ?? 0
				return [
					h.label.attrs({ title: middle[1], ...sx(styles.field) }).children(
						InputGroup(
							h,
							{ quiet: true, start: middle[0], end: "px", style: styles.frame },
							Input(h, { size: "sm", style: styles.control })
								.key(`${layer.id}:${axis}:center:${px}`)
								.attrs({
									value: String(px),
									"aria-label": middle[1],
									disabled: locked ? "" : undefined,
									spellcheck: "false",
								})
								.on("change", ({ value }) => {
									const typed = Number.parseFloat(value)
									const to = Number.isFinite(typed) ? typed : 0
									return options.dressed([
										[near[1], `calc(50% ${to < 0 ? "-" : "+"} ${Math.abs(to)}px)`],
									])
								}),
						),
					),
				]
			}
		}
	}
	const kept = (axis: Axis) => {
		const { label, words } = AXES[axis]
		const now = constraintOf(layer.styles, axis)
		return h.label.attrs({ title: SAYS[now], ...sx(styles.field, styles.wide) }).children(
			InputGroup(
				h,
				{ quiet: true, start: axis === "x" ? "Keep across" : "Keep down", style: styles.frame },
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:${axis}:${now}`)
					.attrs({ "aria-label": label, disabled: locked ? "" : undefined })
					.on("change", ({ value }) =>
						options.constrained(axis, CONSTRAINTS.find((each) => each === value) ?? "start"),
					)
					.children(
						CONSTRAINTS.map((each) =>
							h.option
								.key(each)
								.attrs({ value: each, title: SAYS[each], selected: now === each ? "" : undefined })
								.children(words[each]),
						),
					),
			),
		)
	}
	return [...offsets("x"), ...offsets("y"), ...(options.framed ? [kept("x"), kept("y")] : [])]
}
