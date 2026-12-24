import {
	COLORS_LEAST,
	COLORS_MOST,
	EFFECTS,
	SCALE,
	shaderIn,
	shaderText,
	SOLID,
	SPEED,
	STRENGTH,
} from "@kira/board/Shader"
import type { Shader } from "@kira/board/Shader"
import type { Html } from "effect/ui/html"
import { inNotation, parseColor, writeColor } from "../ui/uicontext/components/canvas/CssColor.ts"
import { InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { Slider } from "../ui/uicontext/components/Slider.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ColorCells, PickerOn, unnamed } from "./InspectorColor.ts"
import type { Palette } from "./InspectorColor.ts"
import { InspectorList } from "./InspectorList.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { EFFECT_WORDS } from "./Shades.ts"
import type { Layer } from "./StageTypes.ts"

// A shader layer's section of the inspector: its effect, its colors in order, and how it moves
// and looks. Every change writes the whole of its settings, which are the layer's content.

/** A color as a shader takes one: solid, however it was written; undefined when it is no color. */
export const solidOf = (css: string, tokens: Palette["tokens"]): string | undefined => {
	const read = parseColor(unnamed(css, tokens))
	const solid =
		read === null ? "" : writeColor(inNotation({ ...read, alpha: 1 }, "hex")).toLowerCase()
	return SOLID.test(solid) ? solid : undefined
}

/** The list with the one at `from` in the place of the one at `to`. */
export const carried = <A>(list: ReadonlyArray<A>, from: number, to: number): ReadonlyArray<A> => {
	const others = list.filter((_, at) => at !== from)
	return [...others.slice(0, to), ...list.slice(from, from + 1), ...others.slice(to)]
}

const percent = (value: number) => `${Math.round(value * 100)}%`
const times = (value: number) => `${Math.round(value * 100) / 100}×`

export const ShaderFields = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** the color whose picker is open, by its key */
		readonly picking: string | null
		readonly palette: Palette
		readonly to: {
			/** the shader's settings, shown while something is dragged (live), or kept */
			readonly contentSet: (content: string, live: boolean) => M
			readonly picking: (key: string | null) => M
		}
	},
) => {
	const { layer, locked, picking, palette, to } = options
	const shader = shaderIn(layer.content)
	if (shader === undefined) {
		return false
	}
	const { colors } = shader
	const set = (change: Partial<Shader>, live = false) =>
		to.contentSet(shaderText({ ...shader, ...change }), live)
	const recolored = (index: number, css: string, live: boolean) => {
		const color = solidOf(css, palette.tokens)
		return set(
			color === undefined
				? {}
				: { colors: colors.map((each, at) => (at === index ? color : each)) },
			live,
		)
	}
	const slider = (
		key: "speed" | "scale" | "strength",
		label: string,
		range: { readonly min: number; readonly max: number; readonly step: number },
		format: (value: number) => string,
	) =>
		h.div
			.key(key)
			.attrs(sx(styles.wide))
			.children(
				Slider(h, {
					key: `${layer.id}:shader:${key}`,
					label,
					value: shader[key],
					...range,
					format,
					disabled: locked,
					onMove: (value) => set({ [key]: value }, true),
					onCommit: (value) => set({ [key]: value }),
				}),
			)
	return Section(
		h,
		"Shader",
		!locked &&
			colors.length < COLORS_MOST &&
			IconButton(h, {
				label: "Add color",
				icon: "plus",
				on: set({ colors: [...colors, "#ffffff"] }),
			}),
		h.div.attrs(sx(styles.wide)).children(
			InputGroup(
				h,
				{ quiet: true, start: "Effect", style: styles.frame },
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:effect:${shader.effect}`)
					.attrs({ "aria-label": "Effect", disabled: locked ? "" : undefined })
					.on("change", ({ value }) => {
						const effect = EFFECTS.find((each) => each === value)
						return effect === undefined ? undefined : set({ effect })
					})
					.children(
						EFFECTS.map((each) =>
							h.option
								.key(each)
								.attrs({ value: each, selected: each === shader.effect ? "" : undefined })
								.children(EFFECT_WORDS[each].name),
						),
					),
			),
		),
		InspectorList(h, {
			label: "Colors",
			locked,
			moved: (from, place) => set({ colors: carried(colors, from, place) }),
			rows: colors.map((color, index) => {
				const key = `shader:${index}`
				const open = picking === key && !locked
				const name = `Color ${index + 1}`
				return {
					index,
					name,
					hidden: false,
					cells: ColorCells(h, {
						key: `${layer.id}:${key}`,
						label: name,
						value: color,
						open,
						locked,
						palette,
						toggled: to.picking(open ? null : key),
						typed: (css) => recolored(index, css, false),
					}),
					hid: undefined,
					removed:
						colors.length > COLORS_LEAST
							? set({ colors: colors.filter((_, at) => at !== index) })
							: undefined,
					under:
						open &&
						PickerOn(h, {
							key: `pick:${layer.id}:${key}`,
							value: color,
							palette,
							tinted: (css, live) => recolored(index, css, live),
							typed: (css) => recolored(index, css, false),
						}),
				}
			}),
		}),
		slider("strength", EFFECT_WORDS[shader.effect].strength, STRENGTH, percent),
		slider("scale", "Scale", SCALE, times),
		slider("speed", "Speed", SPEED, (value) => (value === 0 ? "Still" : times(value))),
	)
}
