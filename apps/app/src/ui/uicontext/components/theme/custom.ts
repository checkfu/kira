import { Schema } from "effect"

// Your own theme, one object for the browser and for Native: the accent and any token you set, by
// its group and name, in the values the token set itself uses ("28px", "150ms", "#0f766e" or
// { light, dark }). The browser writes it as the token variables (`createAppTheme` in ../AppTheme.ts);
// Native lays it over the language its ThemeProvider draws in (`theme` in ../native/Theme.ts).
//
//   export const brand = defineTheme({ accent: { light: "#0f766e", dark: "#5eead4" }, density: { listRow: "40px" } })
//
//   h.div.attrs(themeAttrs(createAppTheme(brand))).children(app)      // web
//   ThemeProvider(h, { props: { theme: brand }, view: (t) => ... })    // Native
//
// Set only the accent and what reads it follows: the focus ring, the brand, the accent signal, the
// text on it and its pressed step, unless the theme sets them too. Native reads six-digit hex colors.

/** A color for both schemes, or one value for both. */
export const ColorValue = /* @__PURE__ */ Schema.Union([
	Schema.String,
	Schema.Struct({ light: Schema.String, dark: Schema.String }),
])
export type ColorValue = typeof ColorValue.Type

const Colors = /* @__PURE__ */ Schema.Record(Schema.String, ColorValue)
const Values = /* @__PURE__ */ Schema.Record(Schema.String, Schema.String)

export const ThemeOptions = /* @__PURE__ */ Schema.Struct({
	/** buttons, links, selection, the focus ring and the first chart series */
	accent: Schema.optional(ColorValue),
	/** text on the accent; white or near-black, whichever reads, when left out */
	accentFg: Schema.optional(ColorValue),
	/** the focus ring; the accent when left out */
	focusRing: Schema.optional(ColorValue),
	/** light, dark, or the page's or device's ("system", the default) */
	scheme: Schema.optional(Schema.Literals(["system", "light", "dark"])),
	/** any color role: surfaces, text, lines, tones */
	color: Schema.optional(Colors),
	status: Schema.optional(Colors),
	priority: Schema.optional(Colors),
	choice: Schema.optional(Colors),
	signal: Schema.optional(Colors),
	/** the type scale, `xxs` to `xxl`, and `sans` / `mono` stacks */
	font: Schema.optional(Values),
	/** font stacks by family: sans, mono, serif */
	family: Schema.optional(Values),
	/** a type role's parts by name: `bodySize`, `bodyLineHeight`, `controlWeight`, `pageTitleTracking`... */
	typography: Schema.optional(Values),
	weight: Schema.optional(Values),
	/** line height as a multiple of the size, by role: `solid`, `title`, `label`, `body`, `prose` */
	leading: Schema.optional(Values),
	/** letter-spacing in em, by role: `display`, `title`, `label`, `caps` */
	tracking: Schema.optional(Values),
	space: Schema.optional(Values),
	stroke: Schema.optional(Values),
	corner: Schema.optional(Values),
	/** heights and widths: `control`, `field`, `menuRow`, `navRow`, `row`, `listRow`, `header`, `sidebar`... */
	density: Schema.optional(Values),
	icon: Schema.optional(Values),
	state: Schema.optional(Values),
	/** durations, curves (`cubic-bezier(...)`), and the `press` and `pop` scales */
	motion: Schema.optional(Values),
	/** lifts as CSS shadows; a phone draws each one's softest layer */
	elevation: Schema.optional(Colors),
})
export type ThemeOptions = typeof ThemeOptions.Type

/** A theme for both hosts, checked as you write it. */
export const defineTheme = <const T extends ThemeOptions>(theme: T): T => theme

// ---- what the accent implies --------------------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/iu

/** Both schemes' values of a color. */
export const pairOf = (value: ColorValue): { readonly light: string; readonly dark: string } =>
	typeof value === "string" ? { light: value, dark: value } : value

const rgb = (hex: string): readonly [number, number, number] => {
	const n = Number.parseInt(hex.slice(1, 7), 16)
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const linear = (c: number) => {
	const v = c / 255
	return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = (hex: string) => {
	const [r, g, b] = rgb(hex)
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}
const ratio = (a: string, b: string) => {
	const [la, lb] = [luminance(a), luminance(b)]
	const [hi, lo] = [Math.max(la, lb), Math.min(la, lb)]
	return (hi + 0.05) / (lo + 0.05)
}
const darker = (hex: string, amount: number) =>
	`#${rgb(hex)
		.map((c) =>
			Math.round(c * (1 - amount))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`

/** White or near-black (the default text), whichever reads better on a hex `background`. */
export const inkOn = (background: string): string =>
	ratio("#ffffff", background) >= ratio("#18181b", background) ? "#ffffff" : "#18181b"

/** The color each role the accent sets takes, by the role's token. */
interface AccentRoles {
	readonly [role: string]: ColorValue
}

/**
 * The color roles a theme's accent sets: the accent, its text (picked for contrast when left out),
 * the focus ring, the brand and its text, and the pressed step (a fifth darker in light, a tenth in
 * dark). Nothing when the theme has no accent. Roles the theme's `color` names win over these.
 */
export const accentRoles = (theme: ThemeOptions): AccentRoles => {
	if (theme.accent === undefined) {
		return {}
	}
	const accent = pairOf(theme.accent)
	const measurable = HEX.test(accent.light) && HEX.test(accent.dark)
	const fg =
		theme.accentFg ??
		(measurable ? { light: inkOn(accent.light), dark: inkOn(accent.dark) } : undefined)
	return {
		accent: theme.accent,
		focusRing: theme.focusRing ?? theme.accent,
		brand: theme.accent,
		...(fg === undefined ? {} : { accentFg: fg, brandFg: fg }),
		...(measurable
			? { accentDeep: { light: darker(accent.light, 0.2), dark: darker(accent.dark, 0.1) } }
			: {}),
	}
}

/** The signal roles the accent sets: `accent` and the text on it. */
export const accentSignals = (theme: ThemeOptions): Readonly<Record<string, ColorValue>> => {
	const roles = accentRoles(theme)
	return roles["accent"] === undefined
		? {}
		: {
				accent: roles["accent"],
				...(roles["accentFg"] === undefined ? {} : { onAccent: roles["accentFg"] }),
			}
}
