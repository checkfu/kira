import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { ArrowHead } from "../canvas/Scene.ts"
import type { DrawStyle } from "../canvas/Viewport.ts"
import { Slider } from "../Slider.ts"
import { type Style, sx } from "../Sx.ts"
import { color, corner, density, font, motion, space, stroke } from "../tokens.stylex.ts"
import { chrome } from "./chrome.ts"
import { Icon, type IconName } from "./icons.ts"
import { backgroundColors, fonts, fontSizes, type StylePick, stickyColors, strokeColors, strokeWidths, type styleRows } from "./style.ts"

// The Style panel: stroke and background colors, fill, stroke width and style, arrowheads and route,
// font, note color and opacity for what's selected or about to be drawn, then layers, alignment and
// actions for the selection. It shows only the rows that apply. Each option is a radio in its row, so
// arrow keys move along a row and Tab moves between rows.

export type ArrangeAction =
	| "back" | "backward" | "forward" | "front"
	| "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "distribute-x" | "distribute-y"
	| "duplicate" | "delete" | "group" | "ungroup" | "lock"

const styles = stylex.create({
	// wide enough for a row of seven swatches: a lone one on a second row reads as another kind.
	// The board lays its own style over this one and says the width again: `look` in
	// whiteboard/Board.ts must change with it. It is never taller than the room it is given: past
	// that it scrolls inside itself, its padding kept, as chrome's panel does
	panel: { width: 228, maxHeight: "100%", gap: space.lg },
	row: { display: "grid", gap: space.sm },
	// colors sit close, as one palette; choices stand apart, each a tile of its own
	options: { display: "flex", flexWrap: "wrap", gap: space.xxs },
	choices: { display: "flex", flexWrap: "wrap", gap: space.md },
	// the thumb at either end stays inside the panel; for a finger, so does its 44px hit area, which
	// the panel's own padding and this one hold half of (8 + 14 = 22), uncut by the panel's edge
	slider: { paddingInline: { default: space.md, "@media (pointer: coarse)": 14 } },
	headed: { display: "flex", justifyContent: "space-between" },
	swatch: {
		display: "grid",
		placeItems: "center",
		// room for the picked ring on every swatch, so picking one never moves the row; a finger's
		// 44px target. Seven of them still make one row on a 390px phone: 7 × 44 + 6 × 2 = 320 of 348
		width: { default: 28, "@media (pointer: coarse)": 44 },
		height: { default: 28, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: "transparent",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	// each swatch carries the same ring, clear until it is the one picked: a 2px gap, then 2px of accent
	chip: {
		width: 20,
		height: 20,
		borderRadius: corner.tag,
		boxShadow: `0 0 0 2px transparent, 0 0 0 4px transparent, inset 0 0 0 ${stroke.hairline} ${color.line}`,
	},
	chipOn: { boxShadow: `0 0 0 2px ${color.overlay}, 0 0 0 4px ${color.accent}, inset 0 0 0 ${stroke.hairline} ${color.line}` },
	// content color: the no-color swatch: a red slash on white, as a drawing would show it
	clear: {
		backgroundImage: "linear-gradient(135deg, transparent 45%, #E03131 45%, #E03131 55%, transparent 55%)",
		backgroundColor: "#FFFFFF",
	},
	option: {
		display: "grid",
		placeItems: "center",
		width: density.field,
		height: density.field,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: color.hover, ":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.selected } },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		scale: { default: 1, ":active": motion.press },
	},
	// the picked one is tinted with the accent, its icon in the accent: no ring
	optionOn: { backgroundColor: `color-mix(in srgb, ${color.accent} 14%, ${color.panel})`, color: color.accent },
	// a word is a tile as the icons are: never narrower than one, wider when the word is
	word: { width: "auto", minWidth: density.field, paddingInline: space.sm },
})

const dyn = stylex.create({ fill: (backgroundColor: string) => ({ backgroundColor }), family: (fontFamily: string) => ({ fontFamily }) })

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").toUpperCase() === (b ?? "").toUpperCase()

export interface StylePanelOptions<M> {
	readonly value: DrawStyle
	readonly rows: ReturnType<typeof styleRows>
	/** how many shapes are selected: alignment needs two, distributing three */
	readonly selected: number
	/** whether the selection holds a group, to offer ungrouping */
	readonly grouped: boolean
	readonly locked: boolean
	readonly onChange: (pick: StylePick, group?: string) => M
	readonly onArrange: (action: ArrangeAction) => M
	readonly style?: Style
}

export const BoardStylePanel = <M>(h: Html.H<M>, options: StylePanelOptions<M>) => {
	const v = options.value
	const r = options.rows
	const row = <C extends View.Input<M, unknown>>(key: string, label: string, children: C, palette = false) =>
		h.div.key(key).attrs(sx(styles.row)).children(
			h.p.attrs({ id: `wb-style-${key}`, ...sx(chrome.heading) }).children(label),
			h.div.attrs({ role: "radiogroup", "aria-labelledby": `wb-style-${key}`, ...sx(palette ? styles.options : styles.choices) }).children(children),
		)
	const swatch = (name: string, value: string | null, current: string | null, pick: StylePick) => {
		const on = value === null ? current === null : same(value, current)
		return h.button.key(value ?? "none").attrs({
			type: "button", role: "radio", "aria-checked": on ? "true" : "false", "aria-label": name, title: name, tabindex: on ? "0" : "-1",
			...sx(styles.swatch),
		}).on("click", options.onChange(pick)).children(h.span.attrs({ "aria-hidden": "true", ...sx(styles.chip, value === null ? styles.clear : dyn.fill(value), on && styles.chipOn) }))
	}
	const option = (key: string, label: string, on: boolean, pick: StylePick, content: IconName | { readonly text: string; readonly family?: string }) =>
		h.button.key(key).attrs({
			type: "button", role: "radio", "aria-checked": on ? "true" : "false", "aria-label": label, title: label, tabindex: on ? "0" : "-1",
			...sx(styles.option, on && styles.optionOn, typeof content !== "string" && styles.word, typeof content !== "string" && content.family !== undefined && dyn.family(content.family)),
		}).on("click", options.onChange(pick)).children(typeof content === "string" ? Icon(h, content) : content.text)
	const action = (key: ArrangeAction, label: string, icon: IconName, on = false) =>
		h.button.key(key).attrs({ type: "button", "aria-label": label, title: label, ...sx(styles.option, on && styles.optionOn) }).on("click", options.onArrange(key)).children(Icon(h, icon))
	const heads: ReadonlyArray<{ readonly head: ArrowHead; readonly label: string; readonly icon: IconName }> = [
		{ head: "none", label: "None", icon: "none" },
		{ head: "arrow", label: "Arrow", icon: "headArrow" },
		{ head: "triangle", label: "Triangle", icon: "headTriangle" },
		{ head: "dot", label: "Dot", icon: "headDot" },
		{ head: "bar", label: "Bar", icon: "headBar" },
	]
	const n = options.selected
	return h.div.attrs({ role: "group", "aria-label": "Style", "data-style-panel": "", ...sx(chrome.panel, styles.panel, options.style) }).children(
		r.stroke && row("stroke", "Stroke", strokeColors.map((c) => swatch(c.name, c.color, v.stroke, { _tag: "stroke", color: c.color })), true),
		r.background && row("background", "Background", [
			swatch("Transparent", null, v.fill, { _tag: "background", color: null }),
			...backgroundColors.map((c) => swatch(c.name, c.color, v.fill, { _tag: "background", color: c.color })),
		], true),
		r.background && v.fill !== null && row("fill", "Fill", [
			option("hachure", "Hachure", v.fillStyle === "hachure", { _tag: "fillStyle", fillStyle: "hachure" }, "hachure"),
			option("cross", "Cross-hatch", v.fillStyle === "cross-hatch", { _tag: "fillStyle", fillStyle: "cross-hatch" }, "cross"),
			option("solid", "Solid", (v.fillStyle ?? "solid") === "solid", { _tag: "fillStyle", fillStyle: "solid" }, "solid"),
		]),
		r.sticky && row("note", "Note color", stickyColors.map((c) => swatch(c.name, c.color, v.sticky, { _tag: "sticky", color: c.color })), true),
		r.strokeWidth && row("width", "Stroke width", strokeWidths.map((w) =>
			option(`w${w.value}`, w.label, v.strokeWidth === w.value, { _tag: "strokeWidth", width: w.value }, { text: w.value === 2 ? "—" : w.value === 4 ? "━" : "▬" }))),
		r.dash && row("dash", "Stroke style", [
			option("solid", "Solid", v.dash === "solid", { _tag: "dash", dash: "solid" }, "thin"),
			option("dashed", "Dashed", v.dash === "dashed", { _tag: "dash", dash: "dashed" }, "dashed"),
			option("dotted", "Dotted", v.dash === "dotted", { _tag: "dash", dash: "dotted" }, "dotted"),
		]),
		r.roughness && row("roughness", "Hand-drawn", [
			option("r0", "None", v.roughness === 0, { _tag: "roughness", roughness: 0 }, "smooth"),
			option("r1", "Some", (v.roughness ?? 1) === 1, { _tag: "roughness", roughness: 1 }, "wobbly"),
			option("r2", "A lot", v.roughness === 2, { _tag: "roughness", roughness: 2 }, "wild"),
		]),
		r.edges && row("edges", "Edges", [
			option("sharp", "Sharp", v.edges === "sharp", { _tag: "edges", edges: "sharp" }, "sharp"),
			option("round", "Round", (v.edges ?? "round") === "round", { _tag: "edges", edges: "round" }, "round"),
		]),
		r.arrow && row("route", "Arrow type", [
			option("straight", "Straight", v.route === "straight", { _tag: "route", route: "straight" }, "straight"),
			option("elbow", "Elbow", v.route === "elbow", { _tag: "route", route: "elbow" }, "elbow"),
			option("curved", "Curved", v.route === "curved", { _tag: "route", route: "curved" }, "curved"),
		]),
		r.heads && row("start", "Start", heads.map((x) => option(x.head, `Start: ${x.label}`, (v.startHead ?? "none") === x.head, { _tag: "startHead", head: x.head }, x.icon))),
		r.heads && row("end", "End", heads.map((x) => option(x.head, `End: ${x.label}`, (v.endHead ?? "arrow") === x.head, { _tag: "endHead", head: x.head }, x.icon))),
		r.font && row("font", "Font", fonts.map((f) => option(f.label, f.label, same(v.font, f.value), { _tag: "font", font: f.value }, { text: "Aa", family: f.value }))),
		r.font && row("size", "Font size", fontSizes.map((s) => option(s.label, `Size ${s.label}`, v.fontSize === s.value, { _tag: "fontSize", size: s.value }, { text: s.label }))),
		r.align && row("textAlign", "Text align", [
			option("left", "Left", (v.align ?? "left") === "left", { _tag: "align", align: "left" }, "textLeft"),
			option("center", "Center", v.align === "center", { _tag: "align", align: "center" }, "textCenter"),
			option("right", "Right", v.align === "right", { _tag: "align", align: "right" }, "textRight"),
		]),
		r.valign && row("verticalAlign", "Vertical align", [
			option("top", "Top", v.valign === "top", { _tag: "valign", valign: "top" }, "alignTop"),
			option("middle", "Middle", (v.valign ?? "middle") === "middle", { _tag: "valign", valign: "middle" }, "alignCenterV"),
			option("bottom", "Bottom", v.valign === "bottom", { _tag: "valign", valign: "bottom" }, "alignBottom"),
		]),
		// named as every other row is; the slider keeps the name for a screen reader
		r.any && h.div.key("opacity").attrs(sx(styles.row)).children(h.p.attrs({ "aria-hidden": "true", ...sx(chrome.heading, styles.headed) }).children(h.span.children("Opacity"), h.span.children(`${Math.round((v.opacity ?? 1) * 100)}%`)), h.div.attrs(sx(styles.slider)).children(Slider(h, {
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
		}))),
		n > 0 && h.div.key("layers").attrs(sx(styles.row)).children(
			h.p.attrs(sx(chrome.heading)).children("Layers"),
			h.div.attrs({ role: "group", "aria-label": "Layers", ...sx(styles.choices) }).children(
				action("back", "Send to back", "back"), action("backward", "Send backward", "backward"),
				action("forward", "Bring forward", "forward"), action("front", "Bring to front", "front"),
			),
		),
		n > 1 && h.div.key("align").attrs(sx(styles.row)).children(
			h.p.attrs(sx(chrome.heading)).children("Align"),
			h.div.attrs({ role: "group", "aria-label": "Align", ...sx(styles.choices) }).children(
				action("left", "Align left", "alignLeft"), action("hcenter", "Center horizontally", "alignCenterH"), action("right", "Align right", "alignRight"),
				n > 2 && action("distribute-x", "Distribute horizontally", "distributeH"),
				action("top", "Align top", "alignTop"), action("vcenter", "Center vertically", "alignCenterV"), action("bottom", "Align bottom", "alignBottom"),
				n > 2 && action("distribute-y", "Distribute vertically", "distributeV"),
			),
		),
		n > 0 && h.div.key("actions").attrs(sx(styles.row)).children(
			h.p.attrs(sx(chrome.heading)).children("Actions"),
			h.div.attrs({ role: "group", "aria-label": "Actions", ...sx(styles.choices) }).children(
				action("duplicate", "Duplicate", "duplicate"),
				action("delete", "Delete", "trash"),
				n > 1 && action("group", "Group", "group"),
				options.grouped && action("ungroup", "Ungroup", "ungroup"),
				action("lock", options.locked ? "Unlock" : "Lock", "lock", options.locked),
			),
		),
	)
}
