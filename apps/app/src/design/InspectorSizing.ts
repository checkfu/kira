import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { SIZINGS, sizingOf } from "./Layers.ts"
import type { Sizing } from "./Layers.ts"
import { scrub, scrubbed } from "./Scrub.ts"
import { styles } from "./InspectorStyles.ts"
import type { Tokening } from "./InspectorTokens.ts"
import type { Layer } from "./StageTypes.ts"

// A layer's width or height: its number, and beside it how it comes by it. One that fits what is in
// it or fills its frame has no number of its own, so the one it is drawn at is shown greyed; typing
// one makes it fixed, and typing a percentage makes it a share of its frame.

const WORDS = { fixed: "Fixed", fit: "Fit", fill: "Fill", relative: "Relative" } as const

export const SIZING_SAYS = {
	fixed: "Stays the size you set.",
	fit: "As big as its content.",
	fill: "Fills its frame.",
	relative: "A share of its frame, in percent.",
} as const satisfies Readonly<Record<Sizing, string>>

const AXES = {
	width: {
		name: "Width",
		caption: "W",
		says: "Fixed keeps the width set. Fit is as wide as what is in it. Fill is as wide as its frame lets it be. Relative is a share of its frame's width.",
	},
	height: {
		name: "Height",
		caption: "H",
		says: "Fixed keeps the height set. Fit is as tall as what is in it. Fill is as tall as its frame lets it be. Relative is a share of its frame's height.",
	},
} as const

/** A size that is one number and px or %, as its field shows it: the number, the unit after it. */
const NUMBERED = /^(-?\d+(?:\.\d+)?)(px|%)$/u

export const SizeField = <M>(
	h: Html.H<M>,
	options: {
		readonly axis: "width" | "height"
		readonly layer: Layer
		readonly parent: Layer | undefined
		readonly locked: boolean
		/** the size it is drawn at; null before it is measured */
		readonly drawn: number | null
		/** the layers picked do not all have this size: the field says so, in place of one's */
		readonly mixed?: boolean
		/** how many edits the page has turned away: one typed and refused shows what it had again */
		readonly refusals?: number
		readonly typed: (value: string) => M
		readonly scrubbed: (value: string, live: boolean) => M
		readonly sized: (as: Sizing) => M
		/** gives the field the tokens it could be, or draws the one it is in its place */
		readonly tokened: Tokening<M>
	},
) => {
	const { axis, layer, parent, locked, drawn } = options
	const { name, caption, says } = AXES[axis]
	const now = sizingOf(layer, parent, axis)
	const written = layer.styles[axis] ?? ""
	// what it fits or fills is said by the choice beside it
	const value = now === "fit" || now === "fill" ? "" : written
	const numbered = NUMBERED.exec(value)
	const hint =
		options.mixed === true ? "Mixed" : drawn === null ? undefined : String(Math.round(drawn))
	const unit =
		numbered?.[2] ??
		(value === "" && hint !== undefined && options.mixed !== true ? "px" : undefined)
	return h.div.attrs({ title: says, ...sx(styles.wide, look.row) }).children(
		options.tokened(
			{ name, caption, props: [axis], style: look.size },
			h.label.attrs(sx(styles.field, look.size)).children(
				InputGroup(
					h,
					{
						quiet: true,
						start:
							locked || scrubbed(value, 0, false) === undefined
								? caption
								: h.span
										.attrs({
											title: "Drag sideways to change",
											"data-from": value,
											...sx(styles.scrub, styles.inFrame),
										})
										.onMount(scrub(({ value: to, live }) => options.scrubbed(to, live)))
										.children(caption),
						...(unit !== undefined && { end: unit }),
						style: styles.frame,
					},
					Input(h, { size: "sm", style: styles.control })
						.key(`${layer.id}:${axis}:${value}:${options.refusals ?? 0}`)
						.attrs({
							value: numbered?.[1] ?? value,
							"aria-label": name,
							placeholder: hint,
							disabled: locked ? "" : undefined,
							spellcheck: "false",
						})
						.on("change", ({ value: to }) => {
							const typed = to.trim()
							// a number typed over a percentage is one too, as one typed over pixels is pixels
							return options.typed(
								unit === "%" && typed !== "" && Number.isFinite(Number(typed))
									? `${typed}%`
									: typed,
							)
						}),
				),
			),
		),
		Select(h, { size: "sm", style: look.kind })
			.key(`${layer.id}:sizing:${axis}:${now ?? ""}`)
			.attrs({ "aria-label": `${name} sizing`, disabled: locked ? "" : undefined })
			.on("change", ({ value: to }) =>
				options.sized(SIZINGS.find((each) => each === to) ?? "fixed"),
			)
			.children(
				// left as CSS has it, or written some way these have no word for
				now === null &&
					h.option
						.key("")
						.attrs({ value: "", selected: "", disabled: "" })
						.children(options.mixed === true ? "Mixed" : written === "" ? "Auto" : "Other"),
				SIZINGS.filter((each) => each !== "relative" || parent !== undefined || now === each).map(
					(each) =>
						h.option
							.key(each)
							.attrs({
								value: each,
								title: SIZING_SAYS[each],
								selected: now === each ? "" : undefined,
							})
							.children(WORDS[each]),
				),
			),
	)
}

const look = stylex.create({
	row: { display: "flex", alignItems: "center", gap: 8 },
	size: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
	kind: { width: 104, flexShrink: 0 },
})
