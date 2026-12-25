import type { VarGroup } from "@stylexjs/stylex"
import { Command } from "effect/ui"
import { Effect, Schema } from "effect"
import { shellVars } from "./appShell.stylex.ts"
import { chart, series } from "./charts/chart.stylex.ts"
import { contrastRatio } from "./contrast.ts"
import { reach } from "./customTheme.stylex.ts"
import { accentRoles, accentSignals, pairOf } from "./theme/custom.ts"
import type { ColorValue } from "./theme/custom.ts"
import { colorValues, tintValues } from "./tokenValues.ts"
import { tint } from "./tints.stylex.ts"
import {
	choice,
	color,
	corner,
	density,
	elevation,
	family,
	font,
	icon,
	motion,
	priority,
	signal,
	space,
	state,
	status,
	stroke,
	syntax,
	typography,
	weight,
} from "./tokens.stylex.ts"

export { defineTheme, ThemeOptions } from "./theme/custom.ts"

// An app's own theme from a few choices: its accent, and any token it wants to change, its feel too
// (density, corners, type, motion). The result sets the same variables a StyleX theme does, as custom
// properties on one element, so it nests and overrides like the themes in themes.stylex.ts and works
// with a color chosen at runtime. Native's ThemeProvider takes the same object as `theme`.
//
//   const brand = defineTheme({ accent: { light: "#0b6bcb", dark: "#5aa9ff" }, density: { listRow: "40px" } })
//   h.div.attrs(themeAttrs(createAppTheme(brand), sx(styles.root))).children(...)

export type { ColorValue }

type Tokens<G> = G extends { readonly __tokens: infer T } ? keyof T & string : never

export type ColorToken = Tokens<typeof color>
export type StatusToken = Tokens<typeof status>
export type PriorityToken = Tokens<typeof priority>
export type ChoiceToken = Tokens<typeof choice>
export type FontToken = Tokens<typeof font>

type Group<G> = Partial<Record<Tokens<G>, string>>

export type Scheme = "system" | "light" | "dark"

export interface AppThemeOptions {
	/** buttons, links, selection, the focus ring and the first chart series */
	readonly accent?: ColorValue
	/** text on the accent; picked for contrast when left out */
	readonly accentFg?: ColorValue
	/** the focus ring; the accent when left out */
	readonly focusRing?: ColorValue
	/**
	 * which of light and dark to show: "system" (default) leaves it to the page, which follows the
	 * device or the person's pick (see `schemeScript` and `ChangeScheme`)
	 */
	readonly scheme?: Scheme
	/** any other color token: surfaces, text, lines, tones */
	readonly color?: Partial<
		Record<Exclude<ColorToken, "accent" | "accentFg" | "focusRing">, ColorValue>
	>
	readonly status?: Partial<Record<StatusToken, ColorValue>>
	readonly priority?: Partial<Record<PriorityToken, ColorValue>>
	readonly choice?: Partial<Record<ChoiceToken, ColorValue>>
	/** code in color, by the kind of word */
	readonly syntax?: Partial<Record<Tokens<typeof syntax>, ColorValue>>
	readonly font?: Partial<Record<FontToken, string>>
	readonly signal?: Partial<Record<Tokens<typeof signal>, ColorValue>>
	/** font stacks: sans, mono, serif */
	readonly family?: Group<typeof family>
	/** a type role's parts: `bodySize`, `controlWeight`, `pageTitleLineHeight`... */
	readonly typography?: Group<typeof typography>
	readonly weight?: Group<typeof weight>
	readonly space?: Group<typeof space>
	readonly stroke?: Group<typeof stroke>
	readonly corner?: Group<typeof corner>
	/** heights and widths; control, field, menuRow, navRow and row still reach 44px under a finger */
	readonly density?: Group<typeof density>
	readonly icon?: Group<typeof icon>
	readonly state?: Group<typeof state>
	/** durations and curves; under reduced motion, move, shift, press and pop still drop out */
	readonly motion?: Group<typeof motion>
	/** lifts as CSS shadows */
	readonly elevation?: Partial<Record<Tokens<typeof elevation>, ColorValue>>
}

export interface AppTheme {
	readonly scheme: Scheme
	/** each token's custom property and its value */
	readonly vars: Readonly<Record<string, string>>
	/** the inline style that applies the theme: the variables and the color scheme */
	readonly style: string
	/** contrast the theme misses, in words: empty when the accent and its text pass WCAG AA */
	readonly issues: ReadonlyArray<string>
}

const cssOf = (value: ColorValue) => {
	const { light, dark } = pairOf(value)
	return light === dark ? light : `light-dark(${light}, ${dark})`
}

/** The custom property behind a StyleX variable: `var(--x1a2b)` is `--x1a2b`. */
const propertyOf = (variable: string) => /var\((--[^,)\s]+)/u.exec(variable)?.[1] ?? variable

const HEX = /^#[0-9a-f]{6}$/iu

export { contrastRatio }

const surfaces = ["app", "panel", "raised", "overlay", "hover", "selected"] as const

const touchRoles: ReadonlySet<string> = new Set(["control", "field", "menuRow", "navRow", "row"])

/** A value that keeps a media query's rule once it's written inline: the touch target, less motion. */
const ruled = (group: string, key: string, value: string) => {
	if (group === "density" && touchRoles.has(key)) {
		return `max(${value}, ${reach.touch})`
	}
	if (group !== "motion") {
		return value
	}
	if (key === "move" || key === "shift") {
		return `calc(${value} * ${reach.motion})`
	}
	if (key === "press" || key === "pop") {
		return `calc(1 - (1 - ${value}) * ${reach.motion})`
	}
	return value
}

const isTint = (key: string): key is keyof typeof tintValues => key in tintValues

/** Builds an app theme over the default tokens. */
export const createAppTheme = (options: AppThemeOptions): AppTheme => {
	const scheme = options.scheme ?? "system"
	const roles = accentRoles(options)
	const colors = { ...roles, ...options.color }
	const vars: Record<string, string> = {}
	const write = <Tokens extends Readonly<Record<string, string>>>(
		group: VarGroup<Tokens>,
		values: Readonly<Record<string, ColorValue | undefined>> | undefined,
		name = "",
	) => {
		// the group's custom properties, by the token each is named for
		const named = new Map(
			Object.entries(group).flatMap(([key, variable]): ReadonlyArray<readonly [string, string]> =>
				typeof variable === "string" ? [[key, variable]] : [],
			),
		)
		for (const [key, value] of Object.entries(values ?? {})) {
			const variable = named.get(key)
			if (value === undefined || variable === undefined) {
				continue
			}
			vars[propertyOf(variable)] = ruled(name, key, cssOf(value))
		}
	}
	write(color, colors)
	write(status, options.status)
	write(priority, options.priority)
	write(choice, options.choice)
	write(syntax, options.syntax)
	write(signal, { ...accentSignals(options), ...options.signal })
	write(font, options.font)
	// font.sans and font.mono are the family group's stacks under their first names: set both
	write(family, {
		...options.family,
		sans: options.font?.sans ?? options.family?.["sans"],
		mono: options.font?.mono ?? options.family?.["mono"],
	})
	write(typography, options.typography)
	write(weight, options.weight)
	write(space, options.space)
	write(stroke, options.stroke)
	write(corner, options.corner)
	write(density, options.density, "density")
	write(icon, options.icon)
	write(state, options.state)
	write(motion, options.motion, "motion")
	write(elevation, options.elevation)
	// the tints mix the color roles: set beside them, they read this theme's roles, not the page's
	for (const [key, { role, percent }] of Object.entries(tintValues)) {
		if (!isTint(key)) {
			continue
		}
		vars[propertyOf(tint[key])] = `color-mix(in srgb, ${color[role]} ${percent}%, transparent)`
	}
	// so does what reads the accent and the sidebar's width
	if (options.accent !== undefined) {
		vars[propertyOf(chart.s1)] = color.accent
		vars[propertyOf(series.color)] = color.accent
	}
	if (options.density?.sidebar !== undefined) {
		vars[propertyOf(shellVars.sidebar)] = `calc(${density.sidebar} + 4px)`
	}

	const accent = options.accent === undefined ? colorValues.accent : pairOf(options.accent)
	const accentFg: ColorValue = roles["accentFg"] ?? colorValues.accentFg

	const issues: Array<string> = []
	for (const mode of ["light", "dark"] as const) {
		const fg = pairOf(accentFg)[mode]
		if (HEX.test(fg) && HEX.test(accent[mode]) && contrastRatio(fg, accent[mode]) < 4.5) {
			issues.push(
				`accentFg on accent in ${mode}: ${contrastRatio(fg, accent[mode]).toFixed(2)}:1, needs 4.5:1`,
			)
		}
		for (const surface of surfaces) {
			const background = pairOf(options.color?.[surface] ?? colorValues[surface])[mode]
			if (!HEX.test(background) || !HEX.test(accent[mode])) {
				continue
			}
			const ratio = contrastRatio(accent[mode], background)
			if (ratio < 4.5) {
				issues.push(`accent on ${surface} in ${mode}: ${ratio.toFixed(2)}:1, needs 4.5:1`)
			}
		}
	}

	// "system" sets no scheme of its own, so the page's (the device's, or the one the person picked) shows
	const style = [
		...Object.entries(vars).map(([name, value]) => `${name}: ${value}`),
		...(scheme === "system" ? [] : [`color-scheme: ${scheme}`]),
	].join("; ")
	return { scheme, vars, style, issues }
}

/** The class and style that put a theme on an element. */
interface ThemeAttrs {
	readonly class: string | undefined
	readonly style: string
}

/**
 * Attributes for the element a theme applies to, with StyleX's own attributes merged in when the
 * element has styles of its own: `h.div.attrs(themeAttrs(theme, sx(styles.root)))`.
 */
export const themeAttrs = (
	theme: AppTheme,
	attrs: { readonly class?: string | undefined; readonly style?: string | undefined } = {},
): ThemeAttrs => ({
	class: attrs.class,
	style:
		attrs.style === undefined || attrs.style === ""
			? theme.style
			: `${theme.style}; ${attrs.style}`,
})

// --- the person's light or dark pick, without a flash ---------------------------------------------
//
// base.css follows the device, and `<html data-scheme="light|dark">` pins one. The pick is kept in
// localStorage; `schemeScript` goes in index.html's <head> and applies it before the first paint, so
// a server-rendered page never shows the wrong scheme first. `ChangeScheme` switches it later.

/** The localStorage key the pick is kept under. */
export const SCHEME_KEY = "uicontext-scheme"

export const SchemeChoice = /* @__PURE__ */ Schema.Literals(["system", "light", "dark"])
export type SchemeChoice = typeof SchemeChoice.Type

/**
 * A script for index.html's <head>, before any stylesheet: applies the saved pick before the page
 * paints. Inline it: `<script>${schemeScript}</script>`, or paste its text.
 */
export const schemeScript = `try{var s=localStorage.getItem("${SCHEME_KEY}");if(s==="light"||s==="dark")document.documentElement.dataset.scheme=s}catch(e){}`

/** The pick applied to the page now: "system" when nothing is pinned. Browser only. */
export const currentScheme = (): Scheme => {
	const pinned =
		typeof document === "undefined" ? undefined : document.documentElement.dataset["scheme"]
	return pinned === "light" || pinned === "dark" ? pinned : "system"
}

/**
 * Switches the page to `scheme` and keeps the pick. Colors change in one frame: transitions are held
 * for that frame (base.css), so controls don't fade between the two schemes.
 *
 *   PickedScheme: ($, { scheme }) => $.evolve({ scheme }).run(ChangeScheme.make({ scheme }).pipe(Command.asNoop))
 */
export const ChangeScheme = /* @__PURE__ */ Command.make(
	"uicontext/ChangeScheme",
	{ args: { scheme: SchemeChoice } },
	({ scheme }) =>
		Effect.sync(() => {
			const html = document.documentElement
			html.setAttribute("data-scheme-changing", "")
			if (scheme === "system") {
				delete html.dataset["scheme"]
			} else {
				html.dataset["scheme"] = scheme
			}
			try {
				if (scheme === "system") {
					localStorage.removeItem(SCHEME_KEY)
				} else {
					localStorage.setItem(SCHEME_KEY, scheme)
				}
			} catch {
				// private browsing: the pick still applies to this page
			}
			// two frames: one to paint the new colors with transitions held, one to let them go
			requestAnimationFrame(() =>
				requestAnimationFrame(() => html.removeAttribute("data-scheme-changing")),
			)
		}),
)
