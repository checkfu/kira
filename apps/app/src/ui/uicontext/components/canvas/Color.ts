// Color conversions for the color picker and inspectors: hex, RGB, HSV (the picker's square and
// hue slider) and HSL. Hex is the stored form: #RRGGBB, or #RRGGBBAA with alpha. Pure functions.

export interface Rgba {
	readonly r: number
	readonly g: number
	readonly b: number
	readonly a: number
}
export interface Hsva {
	readonly h: number
	readonly s: number
	readonly v: number
	readonly a: number
}
export interface Hsla {
	readonly h: number
	readonly s: number
	readonly l: number
	readonly a: number
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const hex2 = (n: number) =>
	Math.round(clamp(n, 0, 255))
		.toString(16)
		.padStart(2, "0")
		.toUpperCase()

/** Reads #RGB, #RGBA, #RRGGBB or #RRGGBBAA, with or without the #; null when it isn't one. */
export const parseHex = (input: string): Rgba | null => {
	const s = input.trim().replace(/^#/u, "")
	if (!/^[0-9a-f]+$/iu.test(s)) {
		return null
	}
	const full = s.length === 3 || s.length === 4 ? Array.from(s, (c) => c + c).join("") : s
	if (full.length !== 6 && full.length !== 8) {
		return null
	}
	const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16)
	return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) / 255 : 1 }
}

/** #RRGGBB, or #RRGGBBAA when not opaque. */
export const toHex = (c: Rgba) =>
	`#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(c.a * 255) : ""}`
/** #RRGGBB, without alpha: what the hex field shows beside a separate alpha field. */
export const toHex6 = (c: Rgba) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`

export const rgbToHsv = ({ r, g, b, a }: Rgba): Hsva => {
	const rn = r / 255,
		gn = g / 255,
		bn = b / 255
	const max = Math.max(rn, gn, bn),
		min = Math.min(rn, gn, bn),
		d = max - min
	let h = 0
	if (d !== 0) {
		if (max === rn) {
			h = ((gn - bn) / d) % 6
		} else if (max === gn) {
			h = (bn - rn) / d + 2
		} else {
			h = (rn - gn) / d + 4
		}
		h *= 60
		if (h < 0) {
			h += 360
		}
	}
	return { h, s: max === 0 ? 0 : d / max, v: max, a }
}

export const hsvToRgb = ({ h, s, v, a }: Hsva): Rgba => {
	const c = v * s,
		x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
		m = v - c
	const [r, g, b] =
		h < 60
			? [c, x, 0]
			: h < 120
				? [x, c, 0]
				: h < 180
					? [0, c, x]
					: h < 240
						? [0, x, c]
						: h < 300
							? [x, 0, c]
							: [c, 0, x]
	return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255, a }
}

export const rgbToHsl = ({ r, g, b, a }: Rgba): Hsla => {
	const { h } = rgbToHsv({ r, g, b, a })
	const rn = r / 255,
		gn = g / 255,
		bn = b / 255
	const max = Math.max(rn, gn, bn),
		min = Math.min(rn, gn, bn)
	const l = (max + min) / 2
	const d = max - min
	const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
	return { h, s, l, a }
}

export const hslToRgb = ({ h, s, l, a }: Hsla): Rgba => {
	const v = l + s * Math.min(l, 1 - l)
	return hsvToRgb({ h, s: v === 0 ? 0 : 2 * (1 - l / v), v, a })
}

/** The color as CSS: rgb(… / alpha). */
export const toCss = (hex: string, opacity = 1) => {
	const c = parseHex(hex)
	if (c === null) {
		return hex
	}
	return `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)} / ${Math.round(c.a * opacity * 1000) / 1000})`
}

// 93% inverted, so white is not quite black
const darkened = (v: number) => 0.93 * 255 - 0.86 * v

/**
 * The color a whiteboard shows in the dark for one kept in the light: turned over, light for dark,
 * with its hue kept. A pastel comes out deep, near black comes out near white, and white comes out
 * as the dark board itself (`SHEET`). What is kept never changes.
 */
export const inDark = (hex: string): string => {
	const c = parseHex(hex)
	if (c === null) {
		return hex
	}
	const r = darkened(c.r),
		g = darkened(c.g),
		b = darkened(c.b)
	// then half a turn of hue, which puts the hue back where it was
	return toHex({
		r: -0.574 * r + 1.43 * g + 0.144 * b,
		g: 0.426 * r + 0.43 * g + 0.144 * b,
		b: 0.426 * r + 1.43 * g - 0.856 * b,
		a: c.a,
	})
}

/** A whiteboard's own surface, light and dark. */
export const SHEET = { light: "#FFFFFF", dark: "#121212" } as const

/** A color of a whiteboard's as CSS that follows the theme. */
export const boardCss = (hex: string, opacity = 1) =>
	parseHex(hex) === null
		? hex
		: `light-dark(${toCss(hex, opacity)}, ${toCss(inDark(hex), opacity)})`

/** Relative luminance: whether light or dark text reads on this color. */
export const isLight = (hex: string) => {
	const c = parseHex(hex)
	if (c === null) {
		return true
	}
	return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255 > 0.6
}

/** What the canvas paints where a shape names no color: its ink, and a sticky note's paper. */
export const defaultInk = "#18181B"
export const defaultSticky = "#FFE58F"

/** The text color that reads on a fill: the default ink on a light one, white on a dark one. */
export const inkOn = (fill: string) => (isLight(fill) ? defaultInk : "#FFFFFF")
