import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./Stage.ts"

// The inspector's border: one for the whole layer, or one for each of its sides. Which side the
// fields are for is picked above them, and is the layer's own: another layer starts at all four.

/** What the fields are for: every side at once, or one. */
export const BORDER_SIDES = ["all", "top", "right", "bottom", "left"] as const
export type BorderSide = (typeof BORDER_SIDES)[number]

const WORDS = { all: "All", top: "Top", right: "Right", bottom: "Bottom", left: "Left" } as const

const ALL = ["top", "right", "bottom", "left"] as const
const PARTS = ["width", "style", "color"] as const
type Part = (typeof PARTS)[number]

/** The properties of one part of the border, on the sides it is for. */
export const borderProps = (side: BorderSide, part: Part): ReadonlyArray<string> =>
	(side === "all" ? ALL : [side]).map((each) => `border-${each}-${part}`)

/** What "+" gives a side that has no border. */
const FIRST = { width: "1px", style: "solid", color: "#d4d4d8" } as const

export const firstBorder = (side: BorderSide) =>
	PARTS.flatMap((part) => borderProps(side, part).map((prop) => [prop, FIRST[part]] as const))

/** A border taken off these sides. */
export const withoutBorder = (sides: ReadonlyArray<BorderSide>) =>
	sides.flatMap((side) =>
		PARTS.flatMap((part) => borderProps(side, part).map((prop) => [prop, ""] as const)),
	)

const bordered = (layer: Layer, side: BorderSide): boolean =>
	PARTS.some((part) => borderProps(side, part).some((prop) => (layer.styles[prop] ?? "") !== ""))

export const Border = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		readonly side: BorderSide
		readonly sided: (side: BorderSide) => M
		readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
		/** the width, style and color of the sides picked */
		readonly fields: C
	},
) => {
	const { layer, locked, side } = options
	if (!bordered(layer, "all")) {
		return Section(
			h,
			"Border",
			!locked &&
				IconButton(h, {
					label: "Add border",
					icon: "plus",
					on: options.dressed(firstBorder("all")),
				}),
		)
	}
	const here = bordered(layer, side)
	const word = side === "all" ? "border" : `${side} border`
	const others = ALL.filter((each) => each !== side && bordered(layer, each))
	return Section(
		h,
		"Border",
		!locked &&
			IconButton(
				h,
				here
					? { label: `Remove ${word}`, icon: "minus", on: options.dressed(withoutBorder([side])) }
					: { label: `Add ${word}`, icon: "plus", on: options.dressed(firstBorder(side)) },
			),
		h.div.attrs(sx(styles.wide)).children(
			SegmentedControl(h, {
				key: `${layer.id}:border-side`,
				label: "Border side",
				size: "sm",
				fullWidth: true,
				value: side,
				options: BORDER_SIDES.map((value) => ({ value, label: WORDS[value] })),
				onChange: (value) => options.sided(BORDER_SIDES.find((each) => each === value) ?? "all"),
			}),
		),
		...(here ? options.fields : []),
		// a line under a card, say: the side picked keeps its border and the rest lose theirs
		side !== "all" &&
			here &&
			others.length > 0 &&
			!locked &&
			h.div.attrs(sx(styles.wide)).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options.dressed(withoutBorder(others)))
					.children(`Only the ${side} side`),
			),
	)
}
