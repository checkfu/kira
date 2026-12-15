import { kindOf, resolved } from "@kira/board/TokenKinds"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ColorPicker } from "../ui/uicontext/components/canvas/ColorPicker.ts"
import { parseColor } from "../ui/uicontext/components/canvas/CssColor.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { styles } from "./InspectorStyles.ts"
import { tokenIn } from "./Layers.ts"

// A color in the inspector: its swatch, its value as CSS writes it, and its picker under them
// while that is open.

/** What every picker offers: the colors the design uses, and its tokens. */
export interface Palette {
	readonly colors: ReadonlyArray<string>
	readonly tokens: ReadonlyArray<{ readonly name: string; readonly value: string }>
}

/** A value with each token it names read as what the token is, for a swatch to show. */
export const unnamed = (css: string, tokens: Palette["tokens"]): string => resolved(css, tokens)

/** The picker itself, on a color as it is written. */
export const PickerOn = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly value: string
		/** where the picker starts while the value is no color it can read; white when not said */
		readonly otherwise?: string
		readonly palette: Palette
		/** a color while it is dragged (live), or let go */
		readonly tinted: (value: string, live: boolean) => M | undefined
		readonly typed: (value: string) => M
	},
) => {
	const shown = unnamed(options.value, options.palette.tokens)
	return ColorPicker(h, {
		key: options.key,
		props: {
			value: parseColor(shown) === null ? (options.otherwise ?? "#FFFFFF") : shown,
			token: tokenIn(options.value) ?? null,
			swatches: options.palette.colors.map((each) => ({ color: each, name: each })),
			tokens: options.palette.tokens.flatMap((each) =>
				kindOf(each, options.palette.tokens) === "color"
					? [{ color: unnamed(each.value, options.palette.tokens), name: each.name }]
					: [],
			),
		},
		onEmit: only({
			RequestedColor: ({ color, live }) => options.tinted(color.toLowerCase(), live),
			RequestedToken: ({ token }) => options.typed(`var(--${token})`),
		}),
	})
}

/** The swatch that opens the picker, and the value beside it. */
export const ColorCells = <M>(
	h: Html.H<M>,
	options: {
		/** tells this field from every other, and from itself on another layer */
		readonly key: string
		readonly label: string
		readonly value: string
		/** what it is drawn with while nothing is written, greyed */
		readonly hint?: string | undefined
		readonly open: boolean
		readonly locked: boolean
		readonly palette: Palette
		readonly toggled: M
		readonly typed: (value: string) => M
	},
): ReadonlyArray<View.Content<M>> => {
	const shown = unnamed(options.value, options.palette.tokens)
	return [
		h.button
			.key("swatch")
			.attrs({
				type: "button",
				"aria-label": `Pick ${options.label.toLowerCase()}`,
				"aria-expanded": options.open ? "true" : "false",
				disabled: options.locked ? "" : undefined,
				...sx(styles.swatch, styles.shade(shown === "" ? "transparent" : shown)),
			})
			.on("click", options.toggled),
		Input(h, { size: "sm", style: styles.control })
			.key(`${options.key}:${options.value}`)
			.attrs({
				"aria-label": options.label,
				value: options.value,
				placeholder: options.hint || undefined,
				disabled: options.locked ? "" : undefined,
				spellcheck: "false",
			})
			.on("change", ({ value }) => options.typed(value.trim())),
	]
}
