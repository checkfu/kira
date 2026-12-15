import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { touchArea } from "../touch.stylex.ts"
import { Effect, Schema } from "effect"
import { SegmentedControl } from "../SegmentedControl.ts"
import { sx } from "../Sx.ts"
import { color, corner, density, font, motion, space, stroke } from "../tokens.stylex.ts"
import { hsvToRgb, parseHex, rgbToHsv } from "./Color.ts"
import {
	channelTexts,
	colorNotations,
	colorOf,
	channelsIn,
	fitted,
	gamutOf,
	inNotation,
	parseColor,
	pickedIn,
	writeColor,
} from "./CssColor.ts"
import type { ColorGamut, ColorNotation, CssColor, Vector } from "./CssColor.ts"
import { dragMount } from "./Drag.ts"
import type { DragPoint } from "./Drag.ts"
import { colorFromScreen, hasEyedropper } from "./Eyedropper.ts"
import { labels, localeSource } from "../Locale.ts"
import { colorPickerLabels } from "../locale/en/colorPicker.ts"

const english = colorPickerLabels
const { t } = labels(english)
type LabelKey = keyof typeof english

// ColorPicker: a saturation and brightness square, hue and alpha sliders, the value in any of CSS's
// notations (hex, RGB, HSL, OKLCH, OKLab, Display P3), the screen eyedropper where the browser has
// one, and swatches: the document's colors and the design tokens, which keep their name when picked.
// Every part works from the keyboard: the square and sliders are sliders (arrows step 1%, Shift
// 10%), and the fields take typed values, or any color CSS can write.
//
// The caller owns the color, as CSS. What is picked is written in the notation it has; choosing
// another notation writes the same color in that one. The square shows one gamut: the one the color
// needs, until a tab chooses. A color hex, RGB and HSL can't hold is written as Display P3. Dragging
// reports each step with `live: true` and the release with `live: false`.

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
	/** only the hex field and the eyedropper, under a palette of the caller's own; a `value` of "" is no color yet. It always answers in hex. */
	compact: Schema.optional(Schema.Boolean),
})
export type ColorPickerProps = typeof ColorPickerProps.Type

const Notation = /* @__PURE__ */ Schema.Literals(colorNotations)
const Gamut = /* @__PURE__ */ Schema.Literals(["srgb", "p3"])

const ColorPickerModel = /* @__PURE__ */ Schema.Struct({
	/** the gamut a tab chose for the square; null while the color says which */
	gamut: Schema.NullOr(Gamut),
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
	DraggedPart: {
		part: Part,
		phase: Schema.Literals(["start", "move", "end"]),
		x: Schema.Number,
		y: Schema.Number,
	},
	PressedPartKey: { part: Part, key: Schema.String, shift: Schema.Boolean },
	PickedNotation: { notation: Notation },
	PickedGamut: { gamut: Gamut },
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
const PickColor = /* @__PURE__ */ Command.make(
	"ColorPicker/PickColor",
	{ args: {}, mode: "switch" },
	() =>
		colorFromScreen.pipe(
			Effect.match({
				onSuccess: (hex) => ColorPickerMessage.SucceededPickColor({ color: hex }),
				onFailure: ({ unsupported }) => ColorPickerMessage.FailedPickColor({ unsupported }),
			}),
		),
)

/** Whether this browser has an eyedropper, so one that does nothing isn't offered. */
const FindEyedropper = /* @__PURE__ */ Mount.make(
	"ColorPicker.FindEyedropper",
	{},
	() => hasEyedropper,
)

const dragOf = (part: typeof Part.Type) => (p: DragPoint) =>
	ColorPickerMessage.DraggedPart({ part, phase: p.phase, x: p.x, y: p.y })
const DragSquare = dragMount("ColorPicker.DragSquare", dragOf("square"))
const DragHue = dragMount("ColorPicker.DragHue", dragOf("hue"))
const DragAlpha = dragMount("ColorPicker.DragAlpha", dragOf("alpha"))

const BLACK = /* @__PURE__ */ colorOf("hex", [0, 0, 0])

/** The caller's color; black while it is none, or one that can't be read. */
const colorIn = (p: ColorPickerProps): CssColor =>
	parseColor(p.value) ?? parseColor(`#${p.value}`) ?? BLACK

/** The square's gamut: the tab's, or the one the color was written for or needs. */
const gamutFor = (css: CssColor, chosen: ColorGamut | null): ColorGamut =>
	chosen ?? (css.notation === "p3" ? "p3" : gamutOf(css))

/** Where the color is on the square and the hue slider; one outside the gamut is where it fits. */
const hsvOf = (css: CssColor, gamut: ColorGamut, hue: number) => {
	const [r, g, b] = fitted(css, gamut)
	const hsv = rgbToHsv({ r: r * 255, g: g * 255, b: b * 255, a: css.alpha })
	return { ...hsv, h: hsv.s === 0 || hsv.v === 0 ? hue : hsv.h }
}

/** A place on the square as a gamut's red, green and blue, 0 to 1. */
const rgbAt = (h: number, s: number, v: number): Vector => {
	const { r, g, b } = hsvToRgb({ h, s, v, a: 1 })
	return [r / 255, g / 255, b / 255]
}

/** A gamut's own color, as CSS the picker is drawn with. */
const paintOf = (gamut: ColorGamut, rgb: Vector) =>
	writeColor(gamut === "p3" ? colorOf("p3", rgb) : pickedIn("srgb", rgb, 1, "hex"))

const pct = (n: number) => Math.round(n * 100)

/** Each notation's name, its three fields, and how far each number goes. */
const NOTATIONS: Readonly<
	Record<
		Exclude<ColorNotation, "hex">,
		{
			readonly name: string
			readonly fields: readonly [LabelKey, LabelKey, LabelKey]
			readonly least: Vector
			readonly most: Vector
		}
	>
> = {
	rgb: {
		name: "RGB",
		fields: ["colorPicker.red", "colorPicker.green", "colorPicker.blue"],
		least: [0, 0, 0],
		most: [255, 255, 255],
	},
	hsl: {
		name: "HSL",
		fields: ["colorPicker.hue", "colorPicker.saturation", "colorPicker.lightness"],
		least: [0, 0, 0],
		most: [360, 100, 100],
	},
	oklch: {
		name: "OKLCH",
		fields: ["colorPicker.lightness", "colorPicker.chroma", "colorPicker.hue"],
		least: [0, 0, 0],
		most: [100, 0.5, 360],
	},
	oklab: {
		name: "OKLab",
		fields: ["colorPicker.lightness", "colorPicker.greenToRed", "colorPicker.blueToYellow"],
		least: [0, -0.5, -0.5],
		most: [100, 0.5, 0.5],
	},
	p3: {
		name: "P3",
		fields: ["colorPicker.red", "colorPicker.green", "colorPicker.blue"],
		least: [0, 0, 0],
		most: [1, 1, 1],
	},
}

const FIELDS = ["x", "y", "z"] as const

/** The text each field shows for a color. */
const fieldsOf = (
	css: CssColor,
): ReadonlyArray<{ readonly field: string; readonly label: LabelKey; readonly text: string }> => {
	if (css.notation === "hex") {
		return [
			{ field: "hex", label: "colorPicker.hex", text: writeColor({ ...css, alpha: 1 }).slice(1) },
		]
	}
	const texts = channelTexts(css, css.notation)
	const { fields } = NOTATIONS[css.notation]
	return FIELDS.map((field, index) => ({
		field,
		label: fields[index] ?? "colorPicker.color",
		text: texts[index] ?? "",
	}))
}

/** Hex that says its own alpha; any other hex, and a name, keeps the one the color has. */
const HEX_WITH_ALPHA = /^#?(?:[0-9a-f]{4}|[0-9a-f]{8})$/iu

/** The color a typed field asks for, or null when the text isn't one. Every field takes a whole color too. */
const fromField = (css: CssColor, field: string, text: string): CssColor | null => {
	const typed = text.trim()
	const whole = parseColor(
		field === "hex" && parseHex(typed) !== null && !typed.startsWith("#") ? `#${typed}` : typed,
	)
	if (whole !== null) {
		return whole.notation === "hex" && whole.alpha === 1 && !HEX_WITH_ALPHA.test(typed)
			? { ...whole, alpha: css.alpha }
			: whole
	}
	const n = Number(typed.replace(/[%°]$/u, ""))
	if (typed === "" || !Number.isFinite(n)) {
		return null
	}
	const within = (least: number, most: number) => Math.min(most, Math.max(least, n))
	if (field === "a") {
		return { ...css, alpha: within(0, 100) / 100 }
	}
	const at = FIELDS.findIndex((each) => each === field)
	if (at === -1 || css.notation === "hex") {
		return null
	}
	const { least, most } = NOTATIONS[css.notation]
	const [x, y, z] = channelsIn(css, css.notation)
	return colorOf(
		css.notation,
		[
			at === 0 ? within(least[0], most[0]) : x,
			at === 1 ? within(least[1], most[1]) : y,
			at === 2 ? within(least[2], most[2]) : z,
		],
		css.alpha,
	)
}

/** Every hue along the slider, in the gamut's own colors. */
const hueStrip = (gamut: ColorGamut) =>
	`linear-gradient(to right in srgb, ${[0, 60, 120, 180, 240, 300, 0].map((h) => paintOf(gamut, rgbAt(h, 1, 1))).join(", ")})`

const styles = stylex.create({
	root: {
		display: "grid",
		gap: space.md,
		width: 240,
		maxWidth: "100%",
		fontSize: font.xs,
		color: color.fg,
	},
	compact: { width: "auto" },
	// content color: the picker draws the colors it offers
	square: {
		position: "relative",
		height: 160,
		borderRadius: corner.tag,
		backgroundImage:
			"linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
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
	// only where the screen has nothing past sRGB to show
	narrow: {
		display: { default: "block", "@media (color-gamut: p3)": "none" },
		margin: 0,
		color: color.muted,
	},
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
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		scale: { default: 1, ":active": motion.press },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
	},
	eyedropperOn: { backgroundColor: color.selected, color: color.fg },
	fields: {
		display: "grid",
		gridTemplateColumns: "64px minmax(0, 1fr) 52px",
		gap: space.xs,
		alignItems: "center",
	},
	select: {
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.xs, "@media (pointer: coarse)": "1rem" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	inputs: {
		display: "grid",
		gridAutoFlow: "column",
		gridAutoColumns: "minmax(0, 1fr)",
		gap: space.xxs,
	},
	input: {
		width: "100%",
		minWidth: 0,
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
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
	swatches: {
		display: "grid",
		gridTemplateColumns: {
			default: "repeat(auto-fill, minmax(20px, 1fr))",
			"@media (pointer: coarse)": "repeat(auto-fill, minmax(44px, 1fr))",
		},
		gap: space.xs,
	},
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
	tokens: {
		display: "grid",
		gap: space.xxs,
		maxHeight: 160,
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	token: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		height: { default: 28, "@media (pointer: coarse)": density.control },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.xs,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	tokenOn: { backgroundColor: color.selected },
	chip: {
		width: 14,
		height: 14,
		flexShrink: 0,
		borderRadius: `calc(${corner.tag} - 2px)`,
		boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.12)",
	},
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
	init: ($) => ({
		gamut: null,
		hue: hsvOf(colorIn($.props), gamutFor(colorIn($.props), null), 0).h,
		draft: null,
		picking: false,
		noEyedropper: false,
	}),
	update: ($, message: ColorPickerMessage) => {
		const p = $.props
		const m = $.model
		const css = colorIn(p)
		const gamut = gamutFor(css, m.gamut)
		const hsv = hsvOf(css, gamut, m.hue)
		const asked = (next: CssColor, live: boolean) =>
			ColorPickerEvents.RequestedColor({
				color: writeColor(p.compact === true ? inNotation(next, "hex") : next),
				live,
			})
		const emit = (next: typeof hsv, live: boolean, hue = m.hue) =>
			$.evolve({ hue }).emit(
				asked(pickedIn(gamut, rgbAt(next.h, next.s, next.v), next.a, css.notation), live),
			)
		// only the alpha: the color's own numbers stay as they are
		const faded = (alpha: number, live: boolean) => $.emit(asked({ ...css, alpha }, live))
		switch (message._tag) {
			case "DraggedPart": {
				const live = message.phase !== "end"
				if (message.part === "square") {
					return emit({ ...hsv, s: message.x, v: 1 - message.y }, live)
				}
				if (message.part === "hue") {
					const h = Math.min(359.9, message.x * 360)
					return emit({ ...hsv, h }, live, h)
				}
				return faded(Math.round(message.x * 100) / 100, live)
			}
			case "PressedPartKey": {
				const step = message.shift ? 0.1 : 0.01
				// physical arrows: the color area and its sliders are drawn left to right in every direction
				const dir =
					message.key === "ArrowRight" || message.key === "ArrowUp"
						? 1
						: message.key === "ArrowLeft" || message.key === "ArrowDown"
							? -1
							: 0
				if (dir === 0) {
					return m
				}
				const clamp = (n: number) => Math.min(1, Math.max(0, n))
				if (message.part === "square") {
					const horizontal = message.key === "ArrowRight" || message.key === "ArrowLeft"
					return emit(
						horizontal
							? { ...hsv, s: clamp(hsv.s + dir * step) }
							: { ...hsv, v: clamp(hsv.v + dir * step) },
						false,
					)
				}
				if (message.part === "hue") {
					const h = Math.min(359.9, Math.max(0, hsv.h + dir * step * 360))
					return emit({ ...hsv, h }, false, h)
				}
				return faded(clamp(Math.round((css.alpha + dir * step) * 100) / 100), false)
			}
			case "PickedNotation":
				return $.evolve({ gamut: null, draft: null }).emit(
					asked(inNotation(css, message.notation), false),
				)
			case "PickedGamut":
				return $.evolve({ gamut: message.gamut })
			case "UpdatedField":
				return $.evolve({ draft: { field: message.field, text: message.text } })
			case "CommittedField": {
				if (m.draft === null) {
					return m
				}
				const next = fromField(css, m.draft.field, m.draft.text)
				const step = $.evolve({ draft: null })
				return next === null || asked(next, false).color === p.value
					? step
					: step.emit(asked(next, false))
			}
			case "ClickedEyedropper":
				return m.picking ? m : $.evolve({ picking: true }).run(PickColor.make({}))
			case "SucceededPickColor": {
				const picked = parseColor(message.color)
				if (picked === null) {
					return $.evolve({ picking: false })
				}
				const next = { ...inNotation(picked, css.notation), alpha: css.alpha }
				return $.evolve({ picking: false, hue: hsvOf(picked, "srgb", m.hue).h }).emit(
					asked(next, false),
				)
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
		const css = colorIn(p)
		const gamut = gamutFor(css, model.gamut)
		const hsv = hsvOf(css, gamut, model.hue)
		const showAlpha = p.alpha !== false
		const opaque = paintOf(gamut, rgbAt(hsv.h, hsv.s, hsv.v))
		const hue = paintOf(gamut, rgbAt(hsv.h, 1, 1))
		const key =
			(part: typeof Part.Type) =>
			({ key, shift }: { readonly key: string; readonly shift: boolean }) =>
				key.startsWith("Arrow")
					? ColorPickerMessage.PressedPartKey({ part, key, shift })
					: undefined
		const fields = fieldsOf(css)
		const field = (f: { readonly field: string; readonly label: string; readonly text: string }) =>
			h.input
				.key(f.field)
				.attrs({
					type: "text",
					"aria-label": f.label,
					spellcheck: "false",
					autocomplete: "off",
					...sx(styles.input),
				})
				.value(model.draft?.field === f.field ? model.draft.text : f.text)
				.on("input", ({ value }) =>
					ColorPickerMessage.UpdatedField({ field: f.field, text: value }),
				)
				.on("blur", () => ColorPickerMessage.CommittedField())
				.on(
					"keydown",
					({ key }) => (key === "Enter" ? ColorPickerMessage.CommittedField() : undefined),
					{ preventDefault: true },
				)
		return h.div
			.attrs({
				role: "group",
				"aria-label": t(h, "colorPicker.color"),
				...sx(styles.root, p.compact === true && styles.compact),
			})
			.children(
				p.compact !== true &&
					SegmentedControl(h, {
						key: "gamut",
						size: "sm",
						fullWidth: true,
						label: t(h, "colorPicker.gamut"),
						value: gamut,
						options: [
							{ value: "srgb", label: "sRGB" },
							{ value: "p3", label: "P3" },
						],
						onChange: (value) =>
							ColorPickerMessage.PickedGamut({ gamut: value === "p3" ? "p3" : "srgb" }),
					}),
				p.compact !== true &&
					gamut === "p3" &&
					h.p.key("narrow").attrs(sx(styles.narrow)).children(t(h, "colorPicker.thisScreenCanT")),
				p.compact !== true &&
					h.div
						.key("square")
						.attrs({
							role: "slider",
							tabindex: "0",
							"aria-label": t(h, "colorPicker.saturationAndBrightness"),
							"aria-valuetext": t(h, "colorPicker.saturationPctBrightnessPct", {
								pct: pct(hsv.s),
								pct2: pct(hsv.v),
							}),
							"aria-valuenow": String(pct(hsv.s)),
							...sx(styles.square, dyn.hue(hue)),
						})
						.onMount(DragSquare())
						.on("keydown", key("square"), { preventDefault: true })
						.children(
							h.span.attrs(
								sx(
									styles.thumb,
									dyn.at(`${hsv.s * 100}%`, `${(1 - hsv.v) * 100}%`),
									dyn.fill(opaque),
								),
							),
						),
				h.div.attrs(sx(styles.row)).children(
					h.button
						.attrs({
							type: "button",
							"aria-label": t(h, "colorPicker.pickAColorFrom"),
							title: model.noEyedropper
								? t(h, "colorPicker.thisBrowserCanT")
								: t(h, "colorPicker.pickFromTheScreen"),
							"aria-pressed": model.picking ? "true" : "false",
							...sx(styles.eyedropper, model.picking && styles.eyedropperOn),
						})
						.disabled(model.noEyedropper)
						.onMount(
							FindEyedropper().pipe(
								Mount.map((found) =>
									found
										? Component.noop
										: ColorPickerMessage.FailedPickColor({ unsupported: true }),
								),
							),
						)
						.on("click", ColorPickerMessage.ClickedEyedropper())
						.children(
							h.svg
								.attrs({
									width: "16",
									height: "16",
									viewBox: "0 0 24 24",
									fill: "none",
									stroke: "currentColor",
									"stroke-width": "1.7",
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
									"aria-hidden": "true",
								})
								.children(
									h.path.attrs({
										d: "m2 22 1-1h3l9-9M3 21v-3l9-9m3 6 2-2-6-6 2-2a2.1 2.1 0 0 1 3 0l3 3a2.1 2.1 0 0 1 0 3l-2 2",
									}),
								),
						),
					p.compact === true
						? field({
								field: "hex",
								label: t(h, "colorPicker.hex"),
								text:
									p.value === ""
										? ""
										: writeColor(inNotation({ ...css, alpha: 1 }, "hex")).slice(1),
							})
						: h.div.attrs(sx(styles.sliders)).children(
								h.div
									.attrs({
										role: "slider",
										tabindex: "0",
										"aria-label": t(h, "colorPicker.hue"),
										"aria-valuemin": "0",
										"aria-valuemax": "360",
										"aria-valuenow": String(Math.round(hsv.h)),
										...sx(styles.slider, dyn.alpha(hueStrip(gamut))),
									})
									.onMount(DragHue())
									.on("keydown", key("hue"), { preventDefault: true })
									.children(
										h.span.attrs(
											sx(
												styles.thumb,
												styles.sliderThumb,
												dyn.at(`${(hsv.h / 360) * 100}%`, "6px"),
												dyn.fill(hue),
											),
										),
									),
								showAlpha &&
									h.div
										.attrs({
											role: "slider",
											tabindex: "0",
											"aria-label": t(h, "colorPicker.opacity"),
											"aria-valuemin": "0",
											"aria-valuemax": "100",
											"aria-valuenow": String(pct(css.alpha)),
											"aria-valuetext": `${pct(css.alpha)}%`,
											...sx(styles.slider, styles.checker),
										})
										.onMount(DragAlpha())
										.on("keydown", key("alpha"), { preventDefault: true })
										.children(
											h.span.attrs({
												"aria-hidden": "true",
												...sx(
													styles.alphaFill,
													dyn.alpha(`linear-gradient(to right, transparent, ${opaque})`),
												),
											}),
											h.span.attrs(
												sx(
													styles.thumb,
													styles.sliderThumb,
													dyn.at(`${css.alpha * 100}%`, "6px"),
													dyn.fill(opaque),
												),
											),
										),
							),
				),
				p.compact !== true &&
					h.div.attrs(sx(styles.fields)).children(
						h.select
							.attrs({ "aria-label": t(h, "colorPicker.colorFormat"), ...sx(styles.select) })
							.on("change", ({ value }) => {
								const notation = colorNotations.find((each) => each === value)
								return notation === undefined
									? undefined
									: ColorPickerMessage.PickedNotation({ notation })
							})
							.children(
								colorNotations.map((each) =>
									h.option
										.key(each)
										.attrs({ value: each })
										.selected(css.notation === each)
										.children(each === "hex" ? t(h, "colorPicker.hex") : NOTATIONS[each].name),
								),
							),
						h.div
							.attrs(sx(styles.inputs))
							.children(fields.map((f) => field({ ...f, label: t(h, f.label) }))),
						showAlpha
							? field({
									field: "a",
									label: t(h, "colorPicker.opacity"),
									text: `${pct(css.alpha)}%`,
								})
							: h.span(),
					),
				(p.swatches ?? []).length > 0 &&
					h.div
						.attrs({
							role: "group",
							"aria-label": t(h, "colorPicker.documentColors"),
							...sx(styles.swatches),
						})
						.children(
							(p.swatches ?? []).map((s) =>
								h.button
									.key(s.color + s.name)
									.attrs({
										type: "button",
										title: s.name,
										"aria-label": s.name,
										"aria-pressed":
											s.color.toUpperCase() === p.value.toUpperCase() ? "true" : "false",
										...sx(
											styles.swatch,
											styles.checker,
											dyn.alpha(`linear-gradient(${s.color}, ${s.color})`),
											s.color.toUpperCase() === p.value.toUpperCase() && styles.swatchOn,
										),
									})
									.on("click", ColorPickerMessage.ClickedSwatch({ color: s.color, token: null })),
							),
						),
				(p.tokens ?? []).length > 0 &&
					h.div
						.attrs({
							role: "group",
							"aria-label": t(h, "colorPicker.tokens"),
							...sx(styles.tokens),
						})
						.children(
							(p.tokens ?? []).map((t) =>
								h.button
									.key(t.name)
									.attrs({
										type: "button",
										"aria-pressed": p.token === t.name ? "true" : "false",
										...sx(styles.token, p.token === t.name && styles.tokenOn),
									})
									.on("click", ColorPickerMessage.ClickedSwatch({ color: t.color, token: t.name }))
									.children(
										h.span.attrs({ "aria-hidden": "true", ...sx(styles.chip, dyn.fill(t.color)) }),
										h.span.attrs(sx(styles.tokenName)).children(t.name),
									),
							),
						),
			)
	},
})
