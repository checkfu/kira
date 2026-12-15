import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { touchArea } from "../touch.stylex.ts"
import { Effect, Schema } from "effect"
import { sx } from "../Sx.ts"
import { color, corner, density, font, motion, space, stroke } from "../tokens.stylex.ts"
import { hslToRgb, hsvToRgb, parseHex, rgbToHsl, rgbToHsv, toHex, toHex6 } from "./Color.ts"
import { dragMount, type DragPoint } from "./Drag.ts"
import { labels, localeSource } from "../Locale.ts"
import { colorPickerLabels } from "../locale/en/colorPicker.ts"

const english = colorPickerLabels
const { t } = labels(english)
type LabelKey = keyof typeof english

// ColorPicker: a saturation and brightness square, hue and alpha sliders, the value as hex, RGB or
// HSL, the screen eyedropper where the browser has one, and swatches: the document's colors and
// the design tokens, which keep their name when picked. Every part works from the keyboard: the
// square and sliders are sliders (arrows step 1%, Shift 10%), and the fields take typed values.
//
// The caller owns the color (#RRGGBB, or #RRGGBBAA with alpha). Dragging reports each step with
// `live: true` and the release with `live: false`.

export const ColorSwatch = /* @__PURE__ */ Schema.Struct({
	color: Schema.String,
	/** a token's name, "color/accent", or a color's description */
	name: Schema.String,
})
export type ColorSwatch = typeof ColorSwatch.Type

export const ColorPickerProps = /* @__PURE__ */ Schema.Struct({
	value: Schema.String,
	/** the token the value comes from, if any: its swatch shows picked */
	token: Schema.optional(Schema.NullOr(Schema.String)),
	/** colors already in the document */
	swatches: Schema.optional(Schema.Array(ColorSwatch)),
	/** design tokens, by name */
	tokens: Schema.optional(Schema.Array(ColorSwatch)),
	/** show the alpha slider and field; on by default */
	alpha: Schema.optional(Schema.Boolean),
	/** only the hex field and the eyedropper, under a palette of the caller's own; a `value` of "" is no color yet */
	compact: Schema.optional(Schema.Boolean),
})
export type ColorPickerProps = typeof ColorPickerProps.Type

const Format = /* @__PURE__ */ Schema.Literals(["hex", "rgb", "hsl"])
type Format = typeof Format.Type

const ColorPickerModel = /* @__PURE__ */ Schema.Struct({
	format: Format,
	/** the hue to keep while the color is grey, so the square doesn't jump to red */
	hue: Schema.Number,
	/** a field being typed in: which, and its text */
	draft: Schema.NullOr(Schema.Struct({ field: Schema.String, text: Schema.String })),
	/** the eyedropper is open */
	picking: Schema.Boolean,
	/** the eyedropper isn't available here */
	noEyedropper: Schema.Boolean,
})
type ColorPickerModel = typeof ColorPickerModel.Type

const Part = /* @__PURE__ */ Schema.Literals(["square", "hue", "alpha"])
const ColorPickerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	DraggedPart: { part: Part, phase: Schema.Literals(["start", "move", "end"]), x: Schema.Number, y: Schema.Number },
	PressedPartKey: { part: Part, key: Schema.String, shift: Schema.Boolean },
	PickedFormat: { format: Format },
	UpdatedField: { field: Schema.String, text: Schema.String },
	CommittedField: {},
	ClickedEyedropper: {},
	SucceededPickColor: { color: Schema.String },
	FailedPickColor: { unsupported: Schema.Boolean },
	ClickedSwatch: { color: Schema.String, token: Schema.NullOr(Schema.String) },
})
type ColorPickerMessage = typeof ColorPickerMessage.Type

export const ColorPickerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	RequestedColor: { color: Schema.String, live: Schema.Boolean },
	/** a token was picked: store its name with the color */
	RequestedToken: { token: Schema.String, color: Schema.String },
})

/** The screen eyedropper; cancelling it (Escape) is a quiet failure. */
const PickColor = /* @__PURE__ */ Command.make("ColorPicker/PickColor", { args: {}, mode: "switch" }, () =>
	Effect.tryPromise({
		try: async () => {
			const Picker = (globalThis as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
			if (Picker === undefined) throw new Error("unsupported")
			return (await new Picker().open()).sRGBHex
		},
		catch: (error) => (error instanceof Error && error.message === "unsupported" ? "unsupported" : "cancelled"),
	}).pipe(
		Effect.match({
			onSuccess: (hex) => ColorPickerMessage.SucceededPickColor({ color: hex }),
			onFailure: (reason) => ColorPickerMessage.FailedPickColor({ unsupported: reason === "unsupported" }),
		}),
	),
)

/** Whether this browser has an eyedropper, so one that does nothing isn't offered. */
const FindEyedropper = /* @__PURE__ */ Mount.make("ColorPicker.FindEyedropper", {}, () => Effect.sync(() => "EyeDropper" in globalThis))

const dragOf = (part: typeof Part.Type) => (p: DragPoint) => ColorPickerMessage.DraggedPart({ part, phase: p.phase, x: p.x, y: p.y })
const DragSquare = dragMount("ColorPicker.DragSquare", dragOf("square"))
const DragHue = dragMount("ColorPicker.DragHue", dragOf("hue"))
const DragAlpha = dragMount("ColorPicker.DragAlpha", dragOf("alpha"))

const hsvOf = (value: string, hue: number) => {
	const rgb = parseHex(value) ?? { r: 0, g: 0, b: 0, a: 1 }
	const hsv = rgbToHsv(rgb)
	return { ...hsv, h: hsv.s === 0 || hsv.v === 0 ? hue : hsv.h }
}

const pct = (n: number) => Math.round(n * 100)

/** The text each field shows for a color. */
const fieldsOf = (value: string, format: Format): ReadonlyArray<{ readonly field: string; readonly label: LabelKey; readonly text: string }> => {
	const rgb = parseHex(value) ?? { r: 0, g: 0, b: 0, a: 1 }
	if (format === "hex") return [{ field: "hex", label: "colorPicker.hex", text: toHex6(rgb).slice(1) }]
	if (format === "rgb") return [
		{ field: "r", label: "colorPicker.red", text: String(Math.round(rgb.r)) },
		{ field: "g", label: "colorPicker.green", text: String(Math.round(rgb.g)) },
		{ field: "b", label: "colorPicker.blue", text: String(Math.round(rgb.b)) },
	]
	const hsl = rgbToHsl(rgb)
	return [
		{ field: "h", label: "colorPicker.hue", text: String(Math.round(hsl.h)) },
		{ field: "s", label: "colorPicker.saturation", text: String(pct(hsl.s)) },
		{ field: "l", label: "colorPicker.lightness", text: String(pct(hsl.l)) },
	]
}

/** The color a typed field asks for, or null when the text isn't one. */
const fromField = (value: string, field: string, text: string): string | null => {
	const rgb = parseHex(value) ?? { r: 0, g: 0, b: 0, a: 1 }
	const n = Number(text.trim().replace(/%$/u, ""))
	if (field === "hex") {
		const parsed = parseHex(text)
		return parsed === null ? null : toHex({ ...parsed, a: text.replace(/^#/u, "").length === 8 || text.replace(/^#/u, "").length === 4 ? parsed.a : rgb.a })
	}
	if (!Number.isFinite(n)) return null
	const clamp = (x: number, max: number) => Math.min(max, Math.max(0, x))
	if (field === "a") return toHex({ ...rgb, a: clamp(n, 100) / 100 })
	if (field === "r" || field === "g" || field === "b") return toHex({ ...rgb, [field]: clamp(n, 255) })
	const hsl = rgbToHsl(rgb)
	if (field === "h") return toHex(hslToRgb({ ...hsl, h: clamp(n, 360) % 360 }))
	if (field === "s") return toHex(hslToRgb({ ...hsl, s: clamp(n, 100) / 100 }))
	if (field === "l") return toHex(hslToRgb({ ...hsl, l: clamp(n, 100) / 100 }))
	return null
}

const styles = stylex.create({
	root: { display: "grid", gap: space.md, width: 240, maxWidth: "100%", fontSize: font.xs, color: color.fg },
	compact: { width: "auto" },
	// content color: the picker draws the colors it offers
	square: {
		position: "relative",
		height: 160,
		borderRadius: corner.tag,
		backgroundImage: "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
		touchAction: "none",
		cursor: "crosshair",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	thumb: {
		position: "absolute",
		// eslint-disable-next-line no-restricted-syntax -- a point on the color square, which doesn't mirror
		left: 0,
		top: 0,
		width: 14,
		height: 14,
		// eslint-disable-next-line no-restricted-syntax -- a point on the color square, which doesn't mirror
		marginLeft: -7,
		marginTop: -7,
		borderRadius: corner.pill,
		// content color: the thumb's white ring reads on any color under it
		boxShadow: "0 0 0 2px #fff, 0 0 0 3px rgb(0 0 0 / 0.25), inset 0 0 0 1px rgb(0 0 0 / 0.2)",
		pointerEvents: "none",
	},
	row: { display: "flex", alignItems: "center", gap: space.md },
	sliders: { display: "grid", gap: space.md, flexGrow: 1 },
	slider: {
		position: "relative",
		height: 12,
		borderRadius: corner.pill,
		touchAction: "none",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	// content color: the hue strip is every hue
	hue: { backgroundImage: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" },
	// content color: the checkerboard shows transparency, the same in any theme
	checker: {
		backgroundColor: "#fff",
		backgroundImage: "conic-gradient(#ddd 25%, transparent 0 50%, #ddd 0 75%, transparent 0)",
		backgroundSize: "8px 8px",
	},
	sliderThumb: { top: 6 },
	alphaFill: { position: "absolute", inset: 0, borderRadius: corner.pill, pointerEvents: "none" },
	eyedropper: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 28,
		height: 28,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		// a finger gets 44px around it
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": { content: touchArea.content, position: "absolute", insetInline: touchArea.reach, insetBlock: touchArea.reach },
		backgroundColor: { default: "transparent", "@media (hover: hover) and (pointer: fine)": { default: "transparent", ":hover": color.hover } },
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		scale: { default: 1, ":active": motion.press },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
	},
	eyedropperOn: { backgroundColor: color.selected, color: color.fg },
	fields: { display: "grid", gridTemplateColumns: "64px minmax(0, 1fr) 52px", gap: space.xs, alignItems: "center" },
	select: {
		height: { default: `calc(${density.control} - 4px)`, "@media (pointer: coarse)": density.control },
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.xs, "@media (pointer: coarse)": "1rem" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	inputs: { display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0, 1fr)", gap: space.xxs },
	input: {
		width: "100%",
		minWidth: 0,
		height: { default: `calc(${density.control} - 4px)`, "@media (pointer: coarse)": density.control },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.xs, "@media (pointer: coarse)": "1rem" },
		fontVariantNumeric: "tabular-nums",
		outline: { default: "none", ":focus-visible": `${stroke.hairline} solid ${color.focusRing}` },
	},
	// a finger gets a whole swatch
	swatches: { display: "grid", gridTemplateColumns: { default: "repeat(auto-fill, minmax(20px, 1fr))", "@media (pointer: coarse)": "repeat(auto-fill, minmax(44px, 1fr))" }, gap: space.xs },
	swatch: {
		position: "relative",
		aspectRatio: "1",
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.1)",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		"::before": { content: "''", position: "absolute", inset: -3 },
	},
	swatchOn: { boxShadow: `0 0 0 2px ${color.panel}, 0 0 0 3px ${color.fg}` },
	tokens: { display: "grid", gap: space.xxs, maxHeight: 160, overflowY: "auto", overscrollBehavior: "contain" },
	token: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		height: { default: 28, "@media (pointer: coarse)": density.control },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", "@media (hover: hover) and (pointer: fine)": { default: "transparent", ":hover": color.hover } },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	tokenOn: { backgroundColor: color.selected },
	chip: { width: 14, height: 14, flexShrink: 0, borderRadius: `calc(${corner.tag} - 2px)`, boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.12)" },
	tokenName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

const dyn = stylex.create({
	hue: (backgroundColor: string) => ({ backgroundColor }),
	// eslint-disable-next-line no-restricted-syntax -- a point on the color square, which doesn't mirror
	at: (left: string, top: string) => ({ left, top }),
	fill: (backgroundColor: string) => ({ backgroundColor }),
	alpha: (backgroundImage: string) => ({ backgroundImage }),
})

export const ColorPicker = /* @__PURE__ */ Html.component({
	name: "ColorPicker",
	props: ColorPickerProps,
	model: ColorPickerModel,
	message: ColorPickerMessage,
	events: ColorPickerEvents,
	reads: { locale: localeSource },
	restore: (model) => ({ ...model, draft: null, picking: false }),
}).make({
	init: ($) => ({ format: "hex" as const, hue: rgbToHsv(parseHex($.props.value) ?? { r: 0, g: 0, b: 0, a: 1 }).h, draft: null, picking: false, noEyedropper: false }),
	update: ($, message: ColorPickerMessage) => {
		const p = $.props
		const m = $.model
		const hsv = hsvOf(p.value, m.hue)
		const emit = (hsvNext: typeof hsv, live: boolean, hue = m.hue) =>
			$.evolve({ hue }).emit(ColorPickerEvents.RequestedColor({ color: toHex(hsvToRgb(hsvNext)), live }))
		switch (message._tag) {
			case "DraggedPart": {
				const live = message.phase !== "end"
				if (message.part === "square") return emit({ ...hsv, s: message.x, v: 1 - message.y }, live)
				if (message.part === "hue") {
					const h = Math.min(359.9, message.x * 360)
					return emit({ ...hsv, h }, live, h)
				}
				return emit({ ...hsv, a: Math.round(message.x * 100) / 100 }, live)
			}
			case "PressedPartKey": {
				const step = message.shift ? 0.1 : 0.01
				// physical arrows: the color area and its sliders are drawn left to right in every direction
				const dir = message.key === "ArrowRight" || message.key === "ArrowUp" ? 1 : message.key === "ArrowLeft" || message.key === "ArrowDown" ? -1 : 0
				if (dir === 0) return m
				const clamp = (n: number) => Math.min(1, Math.max(0, n))
				if (message.part === "square") {
					const horizontal = message.key === "ArrowRight" || message.key === "ArrowLeft"
					return emit(horizontal ? { ...hsv, s: clamp(hsv.s + dir * step) } : { ...hsv, v: clamp(hsv.v + dir * step) }, false)
				}
				if (message.part === "hue") {
					const h = Math.min(359.9, Math.max(0, hsv.h + dir * step * 360))
					return emit({ ...hsv, h }, false, h)
				}
				return emit({ ...hsv, a: clamp(Math.round((hsv.a + dir * step) * 100) / 100) }, false)
			}
			case "PickedFormat":
				return $.evolve({ format: message.format, draft: null })
			case "UpdatedField":
				return $.evolve({ draft: { field: message.field, text: message.text } })
			case "CommittedField": {
				if (m.draft === null) return m
				const next = fromField(p.value, m.draft.field, m.draft.text)
				const step = $.evolve({ draft: null })
				return next === null || next === p.value ? step : step.emit(ColorPickerEvents.RequestedColor({ color: next, live: false }))
			}
			case "ClickedEyedropper":
				return m.picking ? m : $.evolve({ picking: true }).run(PickColor.make({}))
			case "SucceededPickColor": {
				const rgb = parseHex(message.color)
				if (rgb === null) return $.evolve({ picking: false })
				const current = parseHex(p.value)
				return $.evolve({ picking: false, hue: rgbToHsv(rgb).h }).emit(ColorPickerEvents.RequestedColor({ color: toHex({ ...rgb, a: current?.a ?? 1 }), live: false }))
			}
			case "FailedPickColor":
				return $.evolve({ picking: false, noEyedropper: message.unsupported })
			case "ClickedSwatch":
				return message.token !== null
					? $.emit(ColorPickerEvents.RequestedToken({ token: message.token, color: message.color }))
					: $.emit(ColorPickerEvents.RequestedColor({ color: message.color, live: false }))
		}
	},
	view: (h, model) => {
		const p = h.props
		const hsv = hsvOf(p.value, model.hue)
		const rgb = parseHex(p.value) ?? { r: 0, g: 0, b: 0, a: 1 }
		const showAlpha = p.alpha !== false
		const opaque = toHex6(rgb)
		const key = (part: typeof Part.Type) => ({ key, shift }: { readonly key: string; readonly shift: boolean }) =>
			key.startsWith("Arrow") ? ColorPickerMessage.PressedPartKey({ part, key, shift }) : undefined
		const fields = fieldsOf(p.value, model.format)
		const field = (f: { readonly field: string; readonly label: string; readonly text: string }) =>
			h.input.key(f.field).attrs({
				type: "text",
				"aria-label": f.label,
				spellcheck: "false",
				autocomplete: "off",
				...sx(styles.input) }).value(model.draft?.field === f.field ? model.draft.text : f.text)
				.on("input", ({ value }) => ColorPickerMessage.UpdatedField({ field: f.field, text: value }))
				.on("blur", () => ColorPickerMessage.CommittedField())
				.on("keydown", ({ key }) => (key === "Enter" ? ColorPickerMessage.CommittedField() : undefined), { preventDefault: true })
		return h.div.attrs({ role: "group", "aria-label": t(h, "colorPicker.color"), ...sx(styles.root, p.compact === true && styles.compact) }).children(
			p.compact !== true && h.div.attrs({
				role: "slider",
				tabindex: "0",
				"aria-label": t(h, "colorPicker.saturationAndBrightness"),
				"aria-valuetext": t(h, "colorPicker.saturationPctBrightnessPct", { pct: pct(hsv.s), pct2: pct(hsv.v) }),
				"aria-valuenow": String(pct(hsv.s)),
				...sx(styles.square, dyn.hue(`hsl(${Math.round(hsv.h)} 100% 50%)`)),
			}).onMount(DragSquare()).on("keydown", key("square"), { preventDefault: true }).children(
				h.span.attrs(sx(styles.thumb, dyn.at(`${hsv.s * 100}%`, `${(1 - hsv.v) * 100}%`), dyn.fill(opaque))),
			),
			h.div.attrs(sx(styles.row)).children(
				h.button.attrs({
					type: "button",
					"aria-label": t(h, "colorPicker.pickAColorFrom"),
					title: model.noEyedropper ? t(h, "colorPicker.thisBrowserCanT") : t(h, "colorPicker.pickFromTheScreen"),
					"aria-pressed": model.picking ? "true" : "false",
					...sx(styles.eyedropper, model.picking && styles.eyedropperOn) }).disabled(model.noEyedropper).onMount(FindEyedropper().pipe(Mount.map((found) => (found ? Component.noop : ColorPickerMessage.FailedPickColor({ unsupported: true }))))).on("click", ColorPickerMessage.ClickedEyedropper()).children(
					h.svg.attrs({ width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }).children(
						h.path.attrs({ d: "m2 22 1-1h3l9-9M3 21v-3l9-9m3 6 2-2-6-6 2-2a2.1 2.1 0 0 1 3 0l3 3a2.1 2.1 0 0 1 0 3l-2 2" }),
					),
				),
				p.compact === true ? field({ field: "hex", label: t(h, "colorPicker.hex"), text: parseHex(p.value) === null ? "" : opaque.slice(1) }) : h.div.attrs(sx(styles.sliders)).children(
					h.div.attrs({
						role: "slider", tabindex: "0", "aria-label": t(h, "colorPicker.hue"), "aria-valuemin": "0", "aria-valuemax": "360", "aria-valuenow": String(Math.round(hsv.h)),
						...sx(styles.slider, styles.hue),
					}).onMount(DragHue()).on("keydown", key("hue"), { preventDefault: true }).children(
						h.span.attrs(sx(styles.thumb, styles.sliderThumb, dyn.at(`${(hsv.h / 360) * 100}%`, "6px"), dyn.fill(`hsl(${Math.round(hsv.h)} 100% 50%)`))),
					),
					showAlpha && h.div.attrs({
						role: "slider", tabindex: "0", "aria-label": t(h, "colorPicker.opacity"), "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct(rgb.a)), "aria-valuetext": `${pct(rgb.a)}%`,
						...sx(styles.slider, styles.checker),
					}).onMount(DragAlpha()).on("keydown", key("alpha"), { preventDefault: true }).children(
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.alphaFill, dyn.alpha(`linear-gradient(to right, transparent, ${opaque})`)) }),
						h.span.attrs(sx(styles.thumb, styles.sliderThumb, dyn.at(`${rgb.a * 100}%`, "6px"), dyn.fill(toHex(rgb)))),
					),
				),
			),
			p.compact !== true && h.div.attrs(sx(styles.fields)).children(
				h.select.attrs({ "aria-label": t(h, "colorPicker.colorFormat"), ...sx(styles.select) })
					.on("change", ({ value }) => ColorPickerMessage.PickedFormat({ format: value === "rgb" ? "rgb" : value === "hsl" ? "hsl" : "hex" }))
					.children(
						(["hex", "rgb", "hsl"] as const).map((f) => h.option.key(f).attrs({ value: f }).selected(model.format === f).children(f === "hex" ? t(h, "colorPicker.hex") : f.toUpperCase())),
					),
				h.div.attrs(sx(styles.inputs)).children(fields.map((f) => field({ ...f, label: t(h, f.label) }))),
				showAlpha ? field({ field: "a", label: t(h, "colorPicker.opacity"), text: `${pct(rgb.a)}%` }) : h.span(),
			),
			(p.swatches ?? []).length > 0 && h.div.attrs({ role: "group", "aria-label": t(h, "colorPicker.documentColors"), ...sx(styles.swatches) }).children(
				(p.swatches ?? []).map((s) => h.button.key(s.color + s.name).attrs({
					type: "button", title: s.name, "aria-label": s.name, "aria-pressed": s.color.toUpperCase() === p.value.toUpperCase() ? "true" : "false",
					...sx(styles.swatch, styles.checker, dyn.alpha(`linear-gradient(${s.color}, ${s.color})`), s.color.toUpperCase() === p.value.toUpperCase() && styles.swatchOn),
				}).on("click", ColorPickerMessage.ClickedSwatch({ color: s.color, token: null }))),
			),
			(p.tokens ?? []).length > 0 && h.div.attrs({ role: "group", "aria-label": t(h, "colorPicker.tokens"), ...sx(styles.tokens) }).children(
				(p.tokens ?? []).map((t) => h.button.key(t.name).attrs({
					type: "button", "aria-pressed": p.token === t.name ? "true" : "false", ...sx(styles.token, p.token === t.name && styles.tokenOn),
				}).on("click", ColorPickerMessage.ClickedSwatch({ color: t.color, token: t.name })).children(
					h.span.attrs({ "aria-hidden": "true", ...sx(styles.chip, dyn.fill(t.color)) }),
					h.span.attrs(sx(styles.tokenName)).children(t.name),
				)),
			),
		)
	},
})
