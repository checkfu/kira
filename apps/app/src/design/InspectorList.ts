import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { GripIcon } from "./InspectorIcons.ts"
import { IconButton } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { listDrag } from "./ListDrag.ts"

// A list in the inspector whose order counts, such as a layer's fills, shadows or filters: each
// row carried by its grip, hidden and shown by its eye, and taken away by its "−".

export interface ListRow<M> {
	/** which it is in the list */
	readonly index: number
	/** what it is called in its buttons' names: "Shadow 1" */
	readonly name: string
	readonly hidden: boolean
	/** the swatch and the values, on the row itself */
	readonly cells: ReadonlyArray<View.Content<M>>
	/** what is under them: a picker, a slider */
	readonly under: View.Input<M, never>
	/** its eye was pressed; undefined for one that can't be hidden */
	readonly hid: M | undefined
	/** its "−" was pressed; undefined for one that has to stay */
	readonly removed: M | undefined
}

export const InspectorList = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly locked: boolean
		readonly rows: ReadonlyArray<ListRow<M>>
		/** the row at `from` carried to the place of the one at `to`, both counted in this list */
		readonly moved: (from: number, to: number) => M
	},
) => {
	const { rows, locked } = options
	return h.ul
		.key(options.label)
		.attrs({ "aria-label": options.label, ...sx(styles.stack, styles.wide) })
		.onMount(listDrag(({ from, to }) => options.moved(from, to)))
		.children(
			rows.map((row, place) => {
				const name = row.name.toLowerCase()
				return h.li
					.key(String(row.index))
					.attrs({ "data-item": String(place), ...sx(styles.stacked) })
					.children(
						h.div.attrs(sx(styles.tinted, row.hidden && styles.faded)).children(
							// carried by its grip, or moved with ↑ and ↓ while that has focus
							!locked &&
								rows.length > 1 &&
								h.button
									.key("grip")
									.attrs({
										type: "button",
										"data-grip": "",
										"aria-label": `Move ${name}`,
										title: "Drag to move, or press ↑ and ↓",
										...sx(styles.grip),
									})
									.children(GripIcon(h)),
							...row.cells,
							!locked &&
								row.hid !== undefined &&
								IconButton(h, {
									label: `${row.hidden ? "Show" : "Hide"} ${name}`,
									icon: row.hidden ? "eyeOff" : "eye",
									pressed: row.hidden,
									on: row.hid,
								}),
							!locked &&
								row.removed !== undefined &&
								IconButton(h, { label: `Remove ${name}`, icon: "minus", on: row.removed }),
						),
						row.under,
					)
			}),
		)
}
