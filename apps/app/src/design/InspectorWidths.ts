import type { Html } from "effect/ui/html"
import { inKey } from "@kira/board/States"
import type { State } from "@kira/board/States"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { FRAME_PRESETS } from "./FramePresets.ts"
import { Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import type { Trying, WidthChange } from "./LayerWidths.ts"

const SCREENS: ReadonlySet<string> = new Set(["Phone", "Tablet", "Desktop"])

/** What a width is shown as: a breakpoint by its name and where it starts, or a number of pixels. */
const widthName = (width: string, pixels: number) =>
	width === String(pixels) ? `${pixels} px` : `${width} · ${pixels} px`

/** The choices of a width: the design's own, and those screens are commonly. */
export const widthOptions = <M>(
	h: Html.H<M>,
	{
		own,
		offered,
		shown,
	}: {
		readonly own: string
		readonly offered: ReadonlyArray<readonly [width: string, pixels: number]>
		/** the value of the one shown: "" for its own, `from:` and a width's name, or pixels */
		readonly shown: string
	},
) => {
	const option = (value: string, name: string) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === shown ? "" : undefined })
			.children(name)
	return [
		option("", own),
		h.optgroup
			.key("widths")
			.attrs({ label: "From a width up" })
			.children(
				offered.map(([width, pixels]) => option(`from:${width}`, widthName(width, pixels))),
			),
		...FRAME_PRESETS.filter(({ group }) => SCREENS.has(group)).map(({ group, presets }) =>
			h.optgroup
				.key(group)
				.attrs({ label: group })
				.children(
					presets.flatMap(({ name, width }, at) =>
						presets.findIndex((each) => each.width === width) === at
							? [option(String(width), `${name} · ${width} px`)]
							: [],
					),
				),
		),
	]
}

/** What a choice of a width says: the pixels to show, and the width's name where it is one to style for. */
export const widthChosen = (
	value: string,
	offered: ReadonlyArray<readonly [width: string, pixels: number]>,
): { readonly width: number; readonly from?: string } | undefined => {
	const named = value.startsWith("from:") ? value.slice("from:".length) : undefined
	const pixels = named === undefined ? undefined : new Map(offered).get(named)
	return named !== undefined
		? pixels === undefined
			? undefined
			: { width: pixels, from: named }
		: value === ""
			? undefined
			: { width: Number(value) }
}

/**
 * How the layer changes with the width of its top frame: the width it is shown at, which is the one
 * being styled when it is one of the design's, and what changes from there.
 */
export const Widths = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: string
		readonly state: State | undefined
		readonly locked: boolean
		/** the top frame's own width, as it says it */
		readonly own: string
		readonly trying: Trying | undefined
		readonly offered: ReadonlyArray<readonly [width: string, pixels: number]>
		readonly changes: ReadonlyArray<WidthChange>
		readonly to: {
			readonly widthShown: (width: number | null, from?: string) => M
			readonly styled: (props: ReadonlyArray<string>, value: string) => M
		}
	},
) => {
	const { layer, locked, own, trying, offered, changes, to } = options
	const from = trying?.from
	const shown =
		trying === undefined ? "" : from === undefined ? String(trying.width) : `from:${from}`
	const listed = from === undefined ? changes : changes.filter(({ width }) => width === from)
	return Section(
		h,
		"Widths",
		false,
		h.div.attrs(sx(styles.field, styles.wide)).children(
			InputGroup(
				h,
				{ quiet: true, start: "Show at", style: styles.frame },
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer}:width:${shown}`)
					.attrs({ "aria-label": "Show at width" })
					.on("change", ({ value }) => {
						const chosen = widthChosen(value, offered)
						return to.widthShown(chosen?.width ?? null, chosen?.from)
					})
					.children(
						widthOptions(h, {
							own: own === "" ? "Its own width" : `Its own width · ${own.replace(/px$/u, " px")}`,
							offered,
							shown,
						}),
					),
			),
		),
		from !== undefined &&
			listed.length === 0 &&
			h.p
				.attrs(sx(styles.holds, styles.wide))
				.children(`Nothing changes from ${from} yet. What you set now is for this width and up.`),
		...listed.map(({ width, state, prop, value }) => {
			const key = inKey({ width, state }, prop)
			const when = [...(from === undefined ? [width] : []), ...(state === undefined ? [] : [state])]
			const said = `${when.length === 0 ? "" : `${when.join(" ")} · `}${prop}: ${value}`
			return h.div
				.key(key)
				.attrs(sx(styles.sidesHead, styles.wide))
				.children(
					h.span.attrs({ title: said, ...sx(styles.holds) }).children(said),
					!locked &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Reset ${prop} from ${width}`,
								title: "Reset to the narrower look",
							})
							.on("click", to.styled([key], ""))
							.children("✕"),
				)
		}),
	)
}
