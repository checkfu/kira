import { UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Schema } from "effect"
import * as stylex from "@stylexjs/stylex"
import { ColorPicker } from "../canvas/ColorPicker.ts"
import { only } from "../Emit.ts"
import { Popover, PopoverTrigger } from "../Popover.ts"
import { sx } from "../Sx.ts"
import { space } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"
import { gridFor, sameColor, shadesOf } from "./palette.ts"
import type { PaletteColor } from "./palette.ts"
import { swatchStyles, swatchFill } from "./swatch.ts"

// PalettePicker: the color a row is at now, and behind it every color it can take: the palette's
// hues, the five shades of the one picked, a hex field with the screen's eyedropper, and the colors
// outside the palette this board already uses. It stays open as colors are tried; Escape or a press
// outside closes it. `asked` opens or closes it from a key: each new count is one press.

const PalettePickerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	PressedKey: {},
	Focused: {},
	Picked: { color: Schema.NullOr(Schema.String) },
})

export const PalettePickerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	PickedColor: { color: Schema.NullOr(Schema.String) },
})

const First = /* @__PURE__ */ Html.ref("PalettePicker.first", "button")

const styles = stylex.create({
	body: { display: "grid", gap: space.md, padding: space.sm },
	part: { display: "grid", gap: space.sm },
	// five across, as the hues are ordered
	grid: { display: "grid", gridTemplateColumns: "repeat(5, max-content)", gap: space.xxs },
})

export const PalettePicker = /* @__PURE__ */ Html.component({
	name: "PalettePicker",
	props: Schema.Struct({
		/** what the color is for, as its row says it: "Stroke" */
		label: Schema.String,
		slot: Schema.Literals(["stroke", "background", "note"]),
		/** the color now; null for none */
		value: Schema.NullOr(Schema.String),
		/** colors outside the palette used on the board, most used first */
		custom: Schema.Array(Schema.String),
		/** how many times its key was pressed */
		asked: Schema.Int,
		/** the key that opens it, for the button's tip */
		hotkey: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: PalettePickerMessage,
	events: PalettePickerEvents,
	restore: false,
}).make({
	init: () => ({ open: false }),
	onPropsChange: (props, previous) =>
		props.asked !== previous.asked ? PalettePickerMessage.PressedKey() : undefined,
	update: ($, message) =>
		PalettePickerMessage.match(message, {
			Toggled: ({ open }) => $.evolve({ open }),
			// opened by its key, nothing in it has the keyboard yet: its first color takes it
			PressedKey: () =>
				$.model.open
					? $.evolve({ open: false })
					: $.evolve({ open: true }).run(
							HtmlCommand.focus(First, () => PalettePickerMessage.Focused()),
						),
			Focused: () => $.model,
			Picked: ({ color }) => $.emit(PalettePickerEvents.PickedColor({ color })),
		}),
	view: (h, m) => {
		const { label, slot, value, custom, hotkey } = h.props
		const id = h.id("colors")
		const swatch = (each: PaletteColor, first = false) => {
			const on = sameColor(each.color, value)
			const button = h.button.key(each.name).attrs({
				type: "button",
				"aria-label": each.name,
				title: each.color === null ? each.name : `${each.name} ${each.color}`,
				"aria-pressed": on ? "true" : "false",
				...sx(swatchStyles.swatch),
			})
			return (first ? button.ref(First) : button)
				.on("click", PalettePickerMessage.Picked({ color: each.color }))
				.children(
					h.span.attrs({
						"aria-hidden": "true",
						...sx(swatchStyles.chip, swatchFill(each.color), on && swatchStyles.chipOn),
					}),
				)
		}
		const part = (title: string, colors: ReadonlyArray<PaletteColor>, leads = false) =>
			h.div
				.key(title)
				.attrs({ role: "group", "aria-label": title, ...sx(styles.part) })
				.children(
					h.p.attrs({ "aria-hidden": "true", ...sx(chrome.heading) }).children(title),
					h.div
						.attrs(sx(styles.grid))
						.children(colors.map((each, n) => swatch(each, leads && n === 0))),
				)
		const shades = shadesOf(value)
		return h.span.children(
			PopoverTrigger(h, { target: id, style: swatchStyles.swatch })
				.attrs({
					"aria-label": `${label}: more colors`,
					"aria-haspopup": "dialog",
					title: hotkey === undefined ? "More colors" : `More colors (${hotkey.toUpperCase()})`,
				})
				.children(
					h.span.attrs({ "aria-hidden": "true", ...sx(swatchStyles.chip, swatchFill(value)) }),
				),
			Popover(h, {
				id,
				open: m.open,
				onToggle: (open) => PalettePickerMessage.Toggled({ open }),
				placement: "right-start",
				label: `${label} colors`,
				children: [
					m.open &&
						h.div.attrs(sx(styles.body)).children(
							part("Colors", gridFor(slot), true),
							shades.length > 0 && part("Shades", shades),
							h.div
								.key("hex")
								.attrs(sx(styles.part))
								.children(
									h.p.attrs({ "aria-hidden": "true", ...sx(chrome.heading) }).children("Hex code"),
									ColorPicker(h, {
										key: "hex",
										props: { value: value ?? "", alpha: false, compact: true },
										onEmit: only({
											RequestedColor: ({ color }) => PalettePickerMessage.Picked({ color }),
										}),
									}),
								),
							custom.length > 0 &&
								part(
									"Most used custom colors",
									custom.map((color) => ({ name: color, color })),
								),
						),
				],
			}),
		)
	},
})
