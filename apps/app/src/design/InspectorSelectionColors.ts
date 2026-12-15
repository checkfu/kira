import type { Html } from "effect/ui/html"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ColorCells, PickerOn } from "./InspectorColor.ts"
import type { Palette } from "./InspectorColor.ts"
import { Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { tokenIn } from "./Layers.ts"
import { isOpen, pickingOf } from "./SelectionColors.ts"
import type { Recolor, UsedColor } from "./SelectionColors.ts"

// The Selection colors section: each color used in what is picked, with how many times, and one
// place to change it everywhere.

export const SelectionColors = <M>(
	h: Html.H<M>,
	options: {
		/** the selected layer, so that a field is made anew for another */
		readonly layer: string
		readonly used: ReadonlyArray<UsedColor>
		/** the one being changed, shown as what it is becoming */
		readonly recolor: Recolor | null
		readonly picking: string | null
		readonly palette: Palette
		readonly locked: boolean
		readonly to: {
			readonly picking: (key: string | null) => M
			readonly recolored: (from: string, to: string, live: boolean) => M
		}
	},
) => {
	const { layer, used, recolor, picking, palette, locked, to } = options
	return (
		used.length > 0 &&
		Section(
			h,
			"Selection colors",
			false,
			h.ul.attrs({ "aria-label": "Selection colors", ...sx(styles.stack, styles.wide) }).children(
				// by place, not by color: a row stays the same one while its color changes
				used.map(({ key, written, uses }, index) => {
					const value = recolor?.from === key ? recolor.to : written
					const open = !locked && isOpen(key, { picking, recolor, used, tokens: palette.tokens })
					const token = tokenIn(value)
					const [swatch, field] = ColorCells(h, {
						key: `${layer}:selection:${index}`,
						label: `Selection color ${index + 1}`,
						value,
						open,
						locked,
						palette,
						toggled: to.picking(open ? null : pickingOf(key)),
						typed: (typed) => to.recolored(key, typed, false),
					})
					return h.li.key(String(index)).children(
						h.div
							.attrs(sx(styles.tinted))
							.children(
								swatch,
								token === undefined
									? field
									: h.span
											.attrs({ title: `The token ${token}`, ...sx(styles.control) })
											.children(Badge(h).children(token)),
								h.span
									.attrs({ title: uses === 1 ? "Used once" : `Used ${uses} times` })
									.children(String(uses)),
							),
						open &&
							PickerOn(h, {
								key: `pick:${layer}:selection:${index}`,
								value,
								palette,
								tinted: (picked, live) => to.recolored(key, picked, live),
								typed: (picked) => to.recolored(key, picked, false),
							}),
					)
				}),
			),
		)
	)
}
