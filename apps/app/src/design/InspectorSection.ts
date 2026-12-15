import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { styles } from "./InspectorStyles.ts"

/** A small button of the inspector: a picture of what it does, its name said and shown on hover. */
export const IconButton = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly icon: "plus" | "minus" | "eye" | "eyeOff" | "tag"
		readonly on: M
		/** for a switch, whether it is on */
		readonly pressed?: boolean
	},
) =>
	Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
		.attrs({
			"aria-label": options.label,
			title: options.label,
			"aria-pressed":
				options.pressed === undefined ? undefined : options.pressed ? "true" : "false",
		})
		.on("click", options.on)
		.children(FrameIcon(h, options.icon))

/**
 * A section of the inspector: its heading, what its heading offers, and its fields. With no
 * fields it is the heading alone, so what a layer has none of takes one row.
 */
export const Section = <
	M,
	const A extends View.Input<M, unknown>,
	const C extends ReadonlyArray<View.Input<M, unknown>>,
>(
	h: Html.H<M>,
	name: string,
	action: A,
	...fields: C
) =>
	h.section
		.attrs({ "aria-label": name, ...sx(styles.group) })
		.children(
			h.div
				.attrs(sx(styles.headed))
				.children(h.h3.attrs(sx(styles.heading)).children(name), action),
			fields.some((each) => each !== false) && h.div.attrs(sx(styles.grid)).children(...fields),
		)
