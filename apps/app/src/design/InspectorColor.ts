import { isColourText } from "@kira/board/ColourText"
import { resolved } from "@kira/board/TokenKinds"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ColorPicker } from "../ui/uicontext/components/canvas/ColorPicker.ts"
import { parseColor } from "../ui/uicontext/components/canvas/CssColor.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { styles } from "./InspectorStyles.ts"
import { tokenIn } from "./Layers.ts"
import { TokenField } from "./TokenField.ts"
import { tokensFor } from "./TokensFor.ts"

// A color in the inspector: its swatch, its value as CSS writes it, and its picker under them
// while that is open.

/** What every picker offers: the colors the design uses, and its tokens. */
export interface Palette {
	readonly colors: ReadonlyArray<string>
	readonly tokens: ReadonlyArray<{ readonly name: string; readonly value: string }>
	/** how many typed colors were turned away: a field is made anew by each, so it shows what is kept */
	readonly refusals?: number
}

/** What a picker offers where the color may also be made one of the design's tokens. */
export interface Offered<M> extends Palette {
	/** this color becomes a token, wherever it is used in what is picked */
	readonly named?: (color: string) => M
}

/** A value with each token it names read as what the token is, for a swatch to show. */
export const unnamed = (css: string, tokens: Palette["tokens"]): string => resolved(css, tokens)

/** What a field says of what it holds that is no color: nothing is drawn with it. */
export const NOT_COLOUR_DRAWN = "Not a color: drawn as nothing."

/** A hex typed without its #, which is how most people write one, read as the color it is. */
export const typedColour = (typed: string): string => {
	const text = typed.trim()
	return /^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu.test(text) && !isColourText(text)
		? `#${text}`
		: text
}

/** What a color field holding this says of it: nothing for a color or for no text at all. */
export const colourFault = (value: string): string | undefined =>
	value === "" || isColourText(value) ? undefined : NOT_COLOUR_DRAWN

/** The picker itself, on a color as it is written. */
export const PickerOn = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly value: string
		/** where the picker starts while the value is no color it can read; white when not said */
		readonly otherwise?: string
		readonly palette: Offered<M>
		/** a color while it is dragged (live), or let go */
		readonly tinted: (value: string, live: boolean) => M | undefined
		readonly typed: (value: string) => M
	},
) => {
	const shown = unnamed(options.value, options.palette.tokens)
	const { named } = options.palette
	const picker = ColorPicker(h, {
		key: options.key,
		props: {
			value: parseColor(shown) === null ? (options.otherwise ?? "#FFFFFF") : shown,
			token: tokenIn(options.value) ?? null,
			swatches: options.palette.colors.map((each) => ({ color: each, name: each })),
			tokens: tokensFor(["color"], options.palette.tokens).map(({ name, value }) => ({
				color: value,
				name,
			})),
		},
		onEmit: only({
			RequestedColor: ({ color, live }) => options.tinted(color.toLowerCase(), live),
			RequestedToken: ({ token }) => options.typed(`var(--${token})`),
		}),
	})
	return h.div
		.attrs(sx(styles.stacked))
		.children(
			picker,
			named !== undefined &&
				tokenIn(options.value) === undefined &&
				parseColor(options.value) !== null &&
				Button(h, { size: "sm", emphasis: "ghost", style: styles.toStart })
					.on("click", named(options.value))
					.children("Turn into a token"),
		)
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
		/** "none" may be written too, as an svg's stroke and fill take it */
		readonly orNone?: boolean
		readonly open: boolean
		readonly locked: boolean
		readonly palette: Offered<M>
		readonly toggled: M
		readonly typed: (value: string) => M
	},
): ReadonlyArray<View.Content<M>> => {
	const shown = unnamed(options.value, options.palette.tokens)
	const colors = tokensFor(["color"], options.palette.tokens)
	const token = tokenIn(options.value)
	const fault =
		options.orNone === true && options.value === "none" ? undefined : colourFault(options.value)
	return [
		h.button
			.key("swatch")
			.attrs({
				type: "button",
				"aria-label": `Pick ${options.label.toLowerCase()}`,
				"aria-expanded": options.open ? "true" : "false",
				disabled: options.locked ? "" : undefined,
				...sx(
					styles.swatch,
					styles.shade(shown === "" || shown === "none" ? "transparent" : shown),
				),
			})
			.on("click", options.toggled),
		// one of the design's is said by its name; the picker offers them all for a plain color
		token !== undefined && colors.some((each) => each.name === token)
			? TokenField(h, {
					key: `${options.key}:token`,
					props: {
						name: options.label,
						caption: "",
						token,
						tokens: colors,
						locked: options.locked,
					},
					onEmit: only({
						Used: ({ token: name }) => options.typed(`var(--${name})`),
						Freed: () => options.typed(shown),
					}),
				})
			: Input(h, { size: "sm", style: styles.control })
					.key(`${options.key}:${options.value}:${options.palette.refusals ?? 0}`)
					.attrs({
						"aria-label": options.label,
						value: options.value,
						"aria-invalid": fault === undefined ? undefined : "true",
						title: fault,
						placeholder: options.hint || undefined,
						disabled: options.locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) => options.typed(typedColour(value))),
	]
}
