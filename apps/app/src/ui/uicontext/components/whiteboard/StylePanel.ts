import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { DrawStyle } from "../canvas/Viewport.ts"
import { Slider } from "../Slider.ts"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, corner, density, font, motion, space, stroke } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"
import { HeadPicker } from "./HeadPicker.ts"
import { Icon } from "./icons.ts"
import type { IconName } from "./icons.ts"
import { PALETTE_KEYS, QUICK_PICKS, sameColor } from "./palette.ts"
import type { PaletteSlot } from "./palette.ts"
import { PalettePicker } from "./PalettePicker.ts"
import { fonts, fontSizes, nearest, strokeWidths } from "./style.ts"
import type { StylePick, styleRows } from "./style.ts"
import { swatchFill, swatchStyles } from "./swatch.ts"

// The Style panel: stroke and background colors, fill, stroke width and style, arrowheads and route,
// font, note color and opacity for what's selected or about to be drawn, then layers, alignment and
// actions for the selection. It shows only the rows that apply. Each option is a radio in its row, so
// arrow keys move along a row and Tab moves between rows.

export type ArrangeAction =
	| "back"
	| "backward"
	| "forward"
	| "front"
	| "left"
	| "hcenter"
	| "right"
	| "top"
	| "vcenter"
	| "bottom"
	| "distribute-x"
	| "distribute-y"
	| "duplicate"
	| "delete"
	| "group"
	| "ungroup"
	| "lock"

const styles = stylex.create({
	// wide enough for a row of colors with the one picked beside them, and for a row of choices.
	// The board lays its own style over this one and says the width again: `look` in
	// whiteboard/Board.ts must change with it. It is never taller than the room it is given: past
	// that it scrolls inside itself, its padding kept, as chrome's panel does
	panel: { width: 228, maxHeight: "100%", gap: space.lg },
	row: { display: "grid", gap: space.sm },
	// colors sit close, as one palette; choices stand apart, each a tile of its own
	options: { display: "flex", flexWrap: "wrap", gap: space.xxs },
	// the quick picks, a line, then the color now, which opens every other
	palette: { display: "flex", alignItems: "center", gap: space.xs },
	choices: { display: "flex", flexWrap: "wrap", gap: space.md },
	// the thumb at either end stays inside the panel; for a finger, so does its 44px hit area, which
	// the panel's own padding and this one hold half of (8 + 14 = 22), uncut by the panel's edge
	slider: { paddingInline: { default: space.md, "@media (pointer: coarse)": 14 } },
	headed: { display: "flex", justifyContent: "space-between" },
	option: {
		display: "grid",
		placeItems: "center",
		width: density.field,
		height: density.field,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: color.hover,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.selected },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		scale: { default: 1, ":active": motion.press },
	},
	// the picked one is tinted with the accent, its icon in the accent: no ring
	optionOn: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 14%, ${color.panel})`,
		color: color.accent,
	},
	// a word is a tile as the icons are: never narrower than one, wider when the word is
	word: { width: "auto", minWidth: density.field, paddingInline: space.sm },
})

const dyn = stylex.create({ family: (fontFamily: string) => ({ fontFamily }) })

export interface StylePanelOptions<M> {
	readonly value: DrawStyle
	readonly rows: ReturnType<typeof styleRows>
	/** how many shapes are selected: alignment needs two, distributing three */
	readonly selected: number
	/** whether the selection holds a group, to offer ungrouping */
	readonly grouped: boolean
	readonly locked: boolean
	/** the colors outside the palette most used on the board, for a row */
	readonly custom: (slot: PaletteSlot) => ReadonlyArray<string>
	/** how many times the key of each row's colors was pressed: a new count opens or closes them */
	readonly asked: { readonly stroke: number; readonly background: number }
	readonly onChange: (pick: StylePick, group?: string) => M
	readonly onArrange: (action: ArrangeAction) => M
	/** opens the one line picked for its points to be changed; left out when there is none to open */
	readonly onEditLine?: M | undefined
	/** opens the picture picked to be cropped; left out, there is no such action */
	readonly onCrop?: M | undefined
	readonly style?: Style
}

export const BoardStylePanel = <M>(h: Html.H<M>, options: StylePanelOptions<M>) => {
	const v = options.value
	const r = options.rows
	const row = <C extends View.Input<M, unknown>>(key: string, label: string, children: C) =>
		h.div
			.key(key)
			.attrs(sx(styles.row))
			.children(
				h.p.attrs({ id: `wb-style-${key}`, ...sx(chrome.heading) }).children(label),
				h.div
					.attrs({
						role: "radiogroup",
						"aria-labelledby": `wb-style-${key}`,
						...sx(styles.choices),
					})
					.children(children),
			)
	const swatch = (
		name: string,
		value: string | null,
		current: string | null,
		pick: StylePick,
		reached: boolean,
	) => {
		const on = sameColor(value, current)
		return h.button
			.key(value ?? "none")
			.attrs({
				type: "button",
				role: "radio",
				"aria-checked": on ? "true" : "false",
				"aria-label": name,
				title: name,
				tabindex: on || reached ? "0" : "-1",
				...sx(swatchStyles.swatch),
			})
			.on("click", options.onChange(pick))
			.children(
				h.span.attrs({
					"aria-hidden": "true",
					...sx(swatchStyles.chip, swatchFill(value), on && swatchStyles.chipOn),
				}),
			)
	}
	// a note's colors open with the key a background's do, where there is no background to pick
	const opener = (slot: PaletteSlot) =>
		slot === "note" ? (r.background ? null : "background") : slot
	const colors = (
		slot: PaletteSlot,
		label: string,
		current: string | null,
		pick: (color: string | null) => StylePick | null,
	) => {
		const opens = opener(slot)
		// with a color outside the quick picks none of them is checked: Tab still reaches the row, at its first
		const outside = !QUICK_PICKS[slot].some((each) => sameColor(each.color, current))
		return h.div
			.key(slot)
			.attrs(sx(styles.row))
			.children(
				h.p.attrs({ id: `wb-style-${slot}`, ...sx(chrome.heading) }).children(label),
				h.div.attrs(sx(styles.palette)).children(
					h.div
						.attrs({
							role: "radiogroup",
							"aria-labelledby": `wb-style-${slot}`,
							...sx(styles.options),
						})
						.children(
							QUICK_PICKS[slot].map((each, n) => {
								const picked = pick(each.color)
								return (
									picked !== null &&
									swatch(each.name, each.color, current, picked, outside && n === 0)
								)
							}),
						),
					h.span.attrs({ "aria-hidden": "true", ...sx(chrome.sep) }),
					PalettePicker(h, {
						// one that takes the key and one that does not are two: the count starting is not a press
						key: `${slot}:${opens ?? ""}`,
						props: {
							label,
							slot,
							value: current,
							custom: options.custom(slot),
							asked: opens === null ? 0 : options.asked[opens],
							hotkey: PALETTE_KEYS.find((each) => each.opens === opens)?.key,
						},
						onEmit: ({ color }) => {
							const picked = pick(color)
							return picked === null ? undefined : options.onChange(picked)
						},
					}),
				),
			)
	}
	const option = (
		key: string,
		label: string,
		on: boolean,
		pick: StylePick,
		content: IconName | { readonly text: string; readonly family?: string },
	) =>
		h.button
			.key(key)
			.attrs({
				type: "button",
				role: "radio",
				"aria-checked": on ? "true" : "false",
				"aria-label": label,
				title: label,
				tabindex: on ? "0" : "-1",
				...sx(
					styles.option,
					on && styles.optionOn,
					typeof content !== "string" && styles.word,
					typeof content !== "string" && content.family !== undefined && dyn.family(content.family),
				),
			})
			.on("click", options.onChange(pick))
			.children(typeof content === "string" ? Icon(h, content) : content.text)
	const action = (key: ArrangeAction, label: string, icon: IconName, on = false) =>
		h.button
			.key(key)
			.attrs({
				type: "button",
				"aria-label": label,
				title: label,
				...sx(styles.option, on && styles.optionOn),
			})
			.on("click", options.onArrange(key))
			.children(Icon(h, icon))
	const n = options.selected
	return h.div
		.attrs({
			role: "group",
			"aria-label": "Style",
			"data-style-panel": "",
			...sx(chrome.panel, styles.panel, options.style),
		})
		.children(
			r.stroke &&
				colors("stroke", "Stroke", v.stroke, (color) =>
					color === null ? null : { _tag: "stroke", color },
				),
			r.background &&
				colors("background", "Background", v.fill, (color) => ({ _tag: "background", color })),
			r.background &&
				v.fill !== null &&
				row("fill", "Fill", [
					option(
						"hachure",
						"Hachure",
						v.fillStyle === "hachure",
						{ _tag: "fillStyle", fillStyle: "hachure" },
						"hachure",
					),
					option(
						"cross",
						"Cross-hatch",
						v.fillStyle === "cross-hatch",
						{ _tag: "fillStyle", fillStyle: "cross-hatch" },
						"cross",
					),
					option(
						"solid",
						"Solid",
						(v.fillStyle ?? "solid") === "solid",
						{ _tag: "fillStyle", fillStyle: "solid" },
						"solid",
					),
				]),
			r.sticky &&
				colors("note", "Note color", v.sticky, (color) =>
					color === null ? null : { _tag: "sticky", color },
				),
			r.strokeWidth &&
				row(
					"width",
					"Stroke width",
					strokeWidths.map((w) =>
						option(
							`w${w.value}`,
							w.label,
							nearest(strokeWidths, v.strokeWidth) === w.value,
							{ _tag: "strokeWidth", width: w.value },
							{ text: w.value === 1 ? "—" : w.value === 2 ? "━" : "▬" },
						),
					),
				),
			r.dash &&
				row("dash", "Stroke style", [
					option("solid", "Solid", v.dash === "solid", { _tag: "dash", dash: "solid" }, "thin"),
					option(
						"dashed",
						"Dashed",
						v.dash === "dashed",
						{ _tag: "dash", dash: "dashed" },
						"dashed",
					),
					option(
						"dotted",
						"Dotted",
						v.dash === "dotted",
						{ _tag: "dash", dash: "dotted" },
						"dotted",
					),
				]),
			r.roughness &&
				row("roughness", "Sloppiness", [
					option(
						"r0",
						"Architect",
						v.roughness === 0,
						{ _tag: "roughness", roughness: 0 },
						"smooth",
					),
					option(
						"r1",
						"Artist",
						(v.roughness ?? 1) === 1,
						{ _tag: "roughness", roughness: 1 },
						"wobbly",
					),
					option(
						"r2",
						"Cartoonist",
						v.roughness === 2,
						{ _tag: "roughness", roughness: 2 },
						"wild",
					),
				]),
			r.edges &&
				row("edges", "Edges", [
					option("sharp", "Sharp", v.edges === "sharp", { _tag: "edges", edges: "sharp" }, "sharp"),
					option(
						"round",
						"Round",
						(v.edges ?? "round") === "round",
						{ _tag: "edges", edges: "round" },
						"round",
					),
				]),
			r.arrow &&
				row("route", "Arrow type", [
					option(
						"straight",
						"Sharp",
						v.route === "straight",
						{ _tag: "route", route: "straight" },
						"straight",
					),
					option(
						"curved",
						"Round",
						v.route === "curved",
						{ _tag: "route", route: "curved" },
						"curved",
					),
					option("elbow", "Elbow", v.route === "elbow", { _tag: "route", route: "elbow" }, "elbow"),
				]),
			r.font &&
				row(
					"font",
					"Font",
					fonts.map((f) =>
						option(
							f.label,
							f.label,
							v.font === f.value,
							{ _tag: "font", font: f.value },
							{ text: "Aa", family: f.value },
						),
					),
				),
			r.font &&
				row(
					"size",
					"Font size",
					fontSizes.map((s) =>
						option(
							s.label,
							`Size ${s.label}`,
							nearest(fontSizes, v.fontSize) === s.value,
							{ _tag: "fontSize", size: s.value },
							{ text: s.label },
						),
					),
				),
			r.align &&
				row("textAlign", "Text align", [
					option(
						"left",
						"Left",
						(v.align ?? "left") === "left",
						{ _tag: "align", align: "left" },
						"textLeft",
					),
					option(
						"center",
						"Center",
						v.align === "center",
						{ _tag: "align", align: "center" },
						"textCenter",
					),
					option(
						"right",
						"Right",
						v.align === "right",
						{ _tag: "align", align: "right" },
						"textRight",
					),
				]),
			r.valign &&
				row("verticalAlign", "Vertical align", [
					option("top", "Top", v.valign === "top", { _tag: "valign", valign: "top" }, "alignTop"),
					option(
						"middle",
						"Middle",
						(v.valign ?? "middle") === "middle",
						{ _tag: "valign", valign: "middle" },
						"alignCenterV",
					),
					option(
						"bottom",
						"Bottom",
						v.valign === "bottom",
						{ _tag: "valign", valign: "bottom" },
						"alignBottom",
					),
				]),
			r.heads &&
				h.div
					.key("heads")
					.attrs(sx(styles.row))
					.children(
						h.p.attrs({ id: "wb-style-heads", ...sx(chrome.heading) }).children("Arrowheads"),
						h.div
							.attrs({ role: "group", "aria-labelledby": "wb-style-heads", ...sx(styles.choices) })
							.children(
								HeadPicker(h, {
									key: "start",
									props: { end: "start", value: v.startHead ?? "none" },
									onEmit: ({ head }) => options.onChange({ _tag: "startHead", head }),
								}),
								HeadPicker(h, {
									key: "end",
									props: { end: "end", value: v.endHead ?? "arrow" },
									onEmit: ({ head }) => options.onChange({ _tag: "endHead", head }),
								}),
							),
					),
			// named as every other row is; the slider keeps the name for a screen reader
			r.any &&
				h.div
					.key("opacity")
					.attrs(sx(styles.row))
					.children(
						h.p
							.attrs({ "aria-hidden": "true", ...sx(chrome.heading, styles.headed) })
							.children(
								h.span.children("Opacity"),
								h.span.children(`${Math.round((v.opacity ?? 1) * 100)}%`),
							),
						h.div.attrs(sx(styles.slider)).children(
							Slider(h, {
								key: "opacity",
								label: "Opacity",
								hideLabel: true,
								showValue: false,
								value: Math.round((v.opacity ?? 1) * 100),
								min: 0,
								max: 100,
								step: 10,
								format: (x) => `${x}%`,
								onMove: (x) => options.onChange({ _tag: "opacity", opacity: x / 100 }, "opacity"),
							}),
						),
					),
			n > 0 &&
				h.div
					.key("layers")
					.attrs(sx(styles.row))
					.children(
						h.p.attrs(sx(chrome.heading)).children("Layers"),
						h.div
							.attrs({ role: "group", "aria-label": "Layers", ...sx(styles.choices) })
							.children(
								action("back", "Send to back", "back"),
								action("backward", "Send backward", "backward"),
								action("forward", "Bring forward", "forward"),
								action("front", "Bring to front", "front"),
							),
					),
			n > 1 &&
				h.div
					.key("align")
					.attrs(sx(styles.row))
					.children(
						h.p.attrs(sx(chrome.heading)).children("Align"),
						h.div
							.attrs({ role: "group", "aria-label": "Align", ...sx(styles.choices) })
							.children(
								action("left", "Align left", "alignLeft"),
								action("hcenter", "Center horizontally", "alignCenterH"),
								action("right", "Align right", "alignRight"),
								n > 2 && action("distribute-x", "Distribute horizontally", "distributeH"),
								action("top", "Align top", "alignTop"),
								action("vcenter", "Center vertically", "alignCenterV"),
								action("bottom", "Align bottom", "alignBottom"),
								n > 2 && action("distribute-y", "Distribute vertically", "distributeV"),
							),
					),
			n > 0 &&
				h.div
					.key("actions")
					.attrs(sx(styles.row))
					.children(
						h.p.attrs(sx(chrome.heading)).children("Actions"),
						h.div.attrs({ role: "group", "aria-label": "Actions", ...sx(styles.choices) }).children(
							options.onEditLine !== undefined &&
								h.button
									.key("edit-line")
									.attrs({
										type: "button",
										"aria-label": "Edit line",
										title: "Edit line",
										...sx(styles.option),
									})
									.on("click", options.onEditLine)
									.children(Icon(h, "points")),
							options.onCrop !== undefined &&
								h.button
									.key("crop")
									.attrs({
										type: "button",
										"aria-label": "Crop",
										title: "Crop — Enter",
										...sx(styles.option),
									})
									.on("click", options.onCrop)
									.children(Icon(h, "crop")),
							action("duplicate", "Duplicate", "duplicate"),
							action("delete", "Delete", "trash"),
							n > 1 && action("group", "Group", "group"),
							options.grouped && action("ungroup", "Ungroup", "ungroup"),
							action("lock", options.locked ? "Unlock" : "Lock", "lock", options.locked),
						),
					),
		)
}
