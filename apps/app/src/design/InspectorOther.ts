import { readStyles } from "@kira/board/CanvasHtml"
import type { Html } from "effect/ui/html"
import { Input, InputGroup } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { Carried } from "./Fonts.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { otherStyles } from "./Owned.ts"
import type { Layer } from "./StageTypes.ts"

// The styles a layer has that nothing else in the inspector shows, as CSS: what a bot, a paste or
// a component gave it. Each can be changed or taken away, and one more written.

/**
 * What a line of CSS typed here sets, a shorthand as the single properties it stands for. With
 * anything in it the board would not take, only that is given, as written: the board refuses it
 * and the page says why, and the rest is not kept behind it.
 */
export const typedStyles = (css: string): ReadonlyArray<readonly [string, string]> => {
	const read = readStyles(css)
	const [left] = read.left
	if (left === undefined) {
		return [...read.styles]
	}
	const colon = left.indexOf(":")
	return [
		colon === -1
			? [left.trim().toLowerCase(), ""]
			: [left.slice(0, colon).trim().toLowerCase(), left.slice(colon + 1).trim()],
	]
}

export const Other = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly parent: Layer | undefined
		readonly font: Carried | undefined
		readonly locked: boolean
		readonly styled: (props: ReadonlyArray<string>, value: string) => M
		readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
	},
) => {
	const { layer, locked } = options
	const rows = otherStyles(layer, options.parent, options.font)
	return Section(
		h,
		"Other styles",
		false,
		rows.length > 0 &&
			h.ul.attrs({ "aria-label": "Other styles", ...sx(styles.stack, styles.wide) }).children(
				rows.map(([prop, value]) =>
					h.li
						.key(prop)
						.attrs({ title: prop, ...sx(styles.tinted) })
						.children(
							InputGroup(
								h,
								{ quiet: true, start: prop, style: styles.frame },
								Input(h, { size: "sm", style: styles.control })
									.key(`${layer.id}:${prop}:${value}`)
									.attrs({
										"aria-label": prop,
										value,
										disabled: locked ? "" : undefined,
										spellcheck: "false",
									})
									.on("change", ({ value: typed }) => options.styled([prop], typed.trim())),
							),
							!locked &&
								IconButton(h, {
									label: `Remove ${prop}`,
									icon: "minus",
									on: options.styled([prop], ""),
								}),
						),
				),
			),
		!locked &&
			h.div.attrs(sx(styles.wide)).children(
				InputGroup(
					h,
					{ quiet: true, style: styles.frame },
					Input(h, { size: "sm", style: styles.control })
						// made anew as the styles change, so what was added does not stay in it
						.key(`${layer.id}:other:${rows.map((row) => row.join(":")).join(";")}`)
						.attrs({
							"aria-label": "Add a style",
							placeholder: "margin-top: 12px",
							spellcheck: "false",
							autocomplete: "off",
						})
						.on("change", ({ value }) => options.dressed(typedStyles(value))),
				),
			),
	)
}
