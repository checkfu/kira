import { hslToRgb, parseHex, rgbToHsl, toHex } from "./Color.ts"
import type { Rgba } from "./Color.ts"
import { namedColors } from "./NamedColors.ts"

// A color as CSS writes it, read into one space and written back in any of the notations a picker
// offers: hex, rgb(), hsl(), oklch(), oklab() and color(display-p3 …). Everything goes through
// linear sRGB with no limits, so a color outside sRGB keeps its numbers until it is written in a
// notation that can't hold it. The matrices are CSS Color 4's; each way back is the inverse worked
// out here, so a color comes back as it went. Pure functions.

export const colorNotations = ["hex", "rgb", "hsl", "oklch", "oklab", "p3"] as const
export type ColorNotation = (typeof colorNotations)[number]

/** The colors a screen can show: sRGB is every screen's, P3 is a wide one's. */
export type ColorGamut = "srgb" | "p3"

export type Vector = readonly [number, number, number]
type Matrix = readonly [Vector, Vector, Vector]

/** A color read from CSS. */
export interface CssColor {
	/** how it was written, or the nearest notation offered: a name is hex, hwb() is hsl, lab() is oklab */
	readonly notation: ColorNotation
	/** linear sRGB, below 0 or above 1 where it is outside sRGB */
	readonly linear: Vector
	readonly alpha: number
	/** its numbers in its own notation as they were written, so a hue is kept on a grey */
	readonly channels: Vector
}

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const times = (m: Matrix, v: Vector): Vector => [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
const each = (v: Vector, f: (n: number) => number): Vector => [f(v[0]), f(v[1]), f(v[2])]

const inverse = (m: Matrix): Matrix => {
	const [[a, b, c], [d, e, f], [g, h, i]] = m
	const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
	return [
		[(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
		[(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
		[(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
	]
}

const SRGB_TO_XYZ: Matrix = [
	[506_752 / 1_228_815, 87_881 / 245_763, 12_673 / 70_218],
	[87_098 / 409_605, 175_762 / 245_763, 12_673 / 175_545],
	[7918 / 409_605, 87_881 / 737_289, 1_001_167 / 1_053_270],
]
const P3_TO_XYZ: Matrix = [
	[608_311 / 1_250_200, 189_793 / 714_400, 198_249 / 1_000_160],
	[35_783 / 156_275, 247_089 / 357_200, 198_249 / 2_500_400],
	[0, 32_229 / 714_400, 5_220_557 / 5_000_800],
]
const XYZ_TO_LMS: Matrix = [
	[0.819022437996703, 0.3619062600528904, -0.1288737815209879],
	[0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
	[0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
]
const LMS_TO_OKLAB: Matrix = [
	[0.210454268309314, 0.7936177747023054, -0.0040720430116193],
	[1.9779985324311684, -2.42859224204858, 0.450593709617411],
	[0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
]
const D50_TO_D65: Matrix = [
	[0.955473421488075, -0.02309845494876471, 0.06325924320057072],
	[-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
	[0.012314014864481998, -0.020507649298898964, 1.330365926242124],
]
const XYZ_TO_SRGB = /* @__PURE__ */ inverse(SRGB_TO_XYZ)
const XYZ_TO_P3 = /* @__PURE__ */ inverse(P3_TO_XYZ)
const LMS_TO_XYZ = /* @__PURE__ */ inverse(XYZ_TO_LMS)
const OKLAB_TO_LMS = /* @__PURE__ */ inverse(LMS_TO_OKLAB)

/** sRGB's curve, which P3 has too; below 0 it is mirrored. */
const encode = (n: number) => {
	const size = Math.abs(n)
	return Math.sign(n) * (size <= 0.0031308 ? size * 12.92 : 1.055 * size ** (1 / 2.4) - 0.055)
}
const decode = (n: number) => {
	const size = Math.abs(n)
	return Math.sign(n) * (size <= 0.04045 ? size / 12.92 : ((size + 0.055) / 1.055) ** 2.4)
}

const oklabOf = (linear: Vector): Vector =>
	times(LMS_TO_OKLAB, each(times(XYZ_TO_LMS, times(SRGB_TO_XYZ, linear)), Math.cbrt))
const fromOklab = (lab: Vector): Vector =>
	times(
		XYZ_TO_SRGB,
		times(
			LMS_TO_XYZ,
			each(times(OKLAB_TO_LMS, lab), (n) => n ** 3),
		),
	)

/** Less chroma than this is a grey, whose hue is only rounding. */
const GREY = 0.00005
const polar = ([l, a, b]: Vector): Vector => {
	const chroma = Math.hypot(a, b)
	return chroma < GREY ? [l, 0, 0] : [l, chroma, ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}
const unpolar = ([l, chroma, hue]: Vector): Vector => [
	l,
	chroma * Math.cos((hue * Math.PI) / 180),
	chroma * Math.sin((hue * Math.PI) / 180),
]

/** The color's red, green and blue in a gamut, 0 to 1 when it is inside it. */
const inGamutOf = (linear: Vector, gamut: ColorGamut): Vector =>
	each(gamut === "srgb" ? linear : times(XYZ_TO_P3, times(SRGB_TO_XYZ, linear)), encode)
const fromGamut = (rgb: Vector, gamut: ColorGamut): Vector => {
	const linear = each(rgb, decode)
	return gamut === "srgb" ? linear : times(XYZ_TO_SRGB, times(P3_TO_XYZ, linear))
}

/** How far past an edge is still on it: the rounding of a color written as oklch() at that edge. */
const EDGE = 0.003
const inside = (rgb: Vector) => rgb.every((n) => n >= -EDGE && n <= 1 + EDGE)
const clamped = (rgb: Vector) => each(rgb, (n) => Math.min(1, Math.max(0, n)))

/** The narrowest gamut that holds a color; P3 for one past both. */
export const gamutOf = (css: CssColor): ColorGamut =>
	inside(inGamutOf(css.linear, "srgb")) ? "srgb" : "p3"

/**
 * The color's red, green and blue in a gamut, each 0 to 1. One outside it is brought in by taking
 * chroma from it until it fits: its lightness and hue stay.
 */
export const fitted = (css: CssColor, gamut: ColorGamut): Vector => {
	const own = inGamutOf(css.linear, gamut)
	if (inside(own)) {
		return clamped(own)
	}
	const [l, chroma, hue] = polar(oklabOf(css.linear))
	if (l >= 1) {
		return [1, 1, 1]
	}
	if (l <= 0) {
		return [0, 0, 0]
	}
	let low = 0
	let high = chroma
	for (let step = 0; step < 24; step++) {
		const middle = (low + high) / 2
		if (inside(inGamutOf(fromOklab(unpolar([l, middle, hue])), gamut))) {
			low = middle
		} else {
			high = middle
		}
	}
	return clamped(inGamutOf(fromOklab(unpolar([l, low, hue])), gamut))
}

const rgbaOf = (css: CssColor): Rgba => {
	const [r, g, b] = each(fitted(css, "srgb"), (n) => n * 255)
	return { r, g, b, a: css.alpha }
}

/** The color's numbers in a notation: 0–255, degrees, percent and so on, as its fields show them. */
export const channelsIn = (css: CssColor, notation: ColorNotation): Vector => {
	if (css.notation === notation && notation !== "hex") {
		return css.channels
	}
	switch (notation) {
		case "hex":
		case "rgb": {
			const { r, g, b } = rgbaOf(css)
			return [r, g, b]
		}
		case "hsl": {
			const { h, s, l } = rgbToHsl(rgbaOf(css))
			return [h, s * 100, l * 100]
		}
		case "oklch": {
			const [l, c, h] = polar(oklabOf(css.linear))
			return [l * 100, c, h]
		}
		case "oklab": {
			const [l, a, b] = oklabOf(css.linear)
			return [l * 100, a, b]
		}
		case "p3":
			return fitted(css, "p3")
	}
}

const linearOf = (notation: ColorNotation, [x, y, z]: Vector): Vector => {
	switch (notation) {
		case "hex":
		case "rgb":
			return fromGamut([x / 255, y / 255, z / 255], "srgb")
		case "hsl": {
			const { r, g, b } = hslToRgb({ h: ((x % 360) + 360) % 360, s: y / 100, l: z / 100, a: 1 })
			return fromGamut([r / 255, g / 255, b / 255], "srgb")
		}
		case "oklch":
			return fromOklab(unpolar([x / 100, y, z]))
		case "oklab":
			return fromOklab([x / 100, y, z])
		case "p3":
			return fromGamut([x, y, z], "p3")
	}
}

/** A color of these numbers in a notation. */
export const colorOf = (notation: ColorNotation, channels: Vector, alpha = 1): CssColor => ({
	notation,
	linear: linearOf(notation, channels),
	alpha: Math.min(1, Math.max(0, alpha)),
	channels,
})

/** The same color, to be written in another notation. */
export const inNotation = (css: CssColor, notation: ColorNotation): CssColor =>
	css.notation === notation ? css : colorOf(notation, channelsIn(css, notation), css.alpha)

/** A color picked by its red, green and blue in a gamut, written as another was. Where that can't hold it, as P3. */
export const pickedIn = (
	gamut: ColorGamut,
	rgb: Vector,
	alpha: number,
	notation: ColorNotation,
): CssColor => {
	const linear = fromGamut(rgb, gamut)
	const picked: CssColor = {
		notation: "p3",
		linear,
		alpha,
		channels: clamped(inGamutOf(linear, "p3")),
	}
	const narrow = notation === "hex" || notation === "rgb" || notation === "hsl"
	return narrow && gamutOf(picked) === "p3" ? picked : inNotation(picked, notation)
}

const rounded = (n: number, digits: number) => String(Number(n.toFixed(digits)) || 0)

/** How many digits each number of a notation is written with. */
const DIGITS: Readonly<Record<ColorNotation, Vector>> = {
	hex: [0, 0, 0],
	rgb: [0, 0, 0],
	hsl: [1, 1, 1],
	oklch: [2, 5, 2],
	oklab: [2, 5, 5],
	p3: [4, 4, 4],
}

/** The numbers of a notation, as its fields show them. */
export const channelTexts = (
	css: CssColor,
	notation: ColorNotation,
): readonly [string, string, string] => {
	const [x, y, z] = channelsIn(css, notation)
	const [dx, dy, dz] = DIGITS[notation]
	return [rounded(x, dx), rounded(y, dy), rounded(z, dz)]
}

/** The color as CSS, in its own notation. */
export const writeColor = (css: CssColor): string => {
	if (css.notation === "hex") {
		return toHex(rgbaOf(css))
	}
	const [x, y, z] = channelTexts(css, css.notation)
	const alpha = css.alpha < 1 ? ` / ${rounded(css.alpha, 3)}` : ""
	switch (css.notation) {
		case "rgb":
			return `rgb(${x} ${y} ${z}${alpha})`
		case "hsl":
			return `hsl(${x} ${y}% ${z}%${alpha})`
		case "oklch":
			return `oklch(${x}% ${y} ${z}${alpha})`
		case "oklab":
			return `oklab(${x}% ${y} ${z}${alpha})`
		case "p3":
			return `color(display-p3 ${x} ${y} ${z}${alpha})`
	}
}

const FUNCTION = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(([^()]*)\)$/u
const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/u
const TURNS = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 } as const

/** One number of a color: a percentage is of `whole`, an angle is in degrees, `none` is 0. */
const numberOf = (text: string, whole: number): number | null => {
	if (text === "none") {
		return 0
	}
	const read = NUMBER.exec(text)
	if (read === null) {
		return null
	}
	const value = Number(read[1])
	const unit = read[2]
	if (unit === undefined) {
		return value
	}
	if (unit === "%") {
		return (value / 100) * whole
	}
	return unit === "deg" || unit === "grad" || unit === "rad" || unit === "turn"
		? value * TURNS[unit]
		: null
}

const cube = (t: number) => (t ** 3 > 216 / 24_389 ? t ** 3 : (116 * t - 16) / (24_389 / 27))

/** CIE Lab, white at 100, as linear sRGB. */
const fromLab = ([l, a, b]: Vector): Vector => {
	const y = (l + 16) / 116
	const white: Vector = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585]
	const xyz: Vector = [
		cube(y + a / 500) * white[0],
		l > 8 ? y ** 3 : l / (24_389 / 27),
		cube(y - b / 200) * white[2],
	]
	return times(XYZ_TO_SRGB, times(D50_TO_D65, xyz))
}

/** Reads a color as CSS writes it; null for what isn't one, or is known only where it is drawn (`currentcolor`, a var). */
export const parseColor = (css: string): CssColor | null => {
	const text = css.trim().toLowerCase()
	const hex = text.startsWith("#") ? parseHex(text) : parseHex(namedColors.get(text) ?? "")
	if (hex !== null) {
		return colorOf("hex", [hex.r, hex.g, hex.b], hex.a)
	}
	const read = FUNCTION.exec(text)
	if (read === null) {
		return null
	}
	const name = (read[1] ?? "").replace(/^(rgb|hsl)a$/u, "$1")
	const [body = "", slashed, ...more] = (read[2] ?? "").split("/").map((part) => part.trim())
	const words = body.split(/\s*,\s*|\s+/u)
	const space = name === "color" ? words.shift() : undefined
	// the older way has the alpha as a fourth number
	const [first = "", second = "", third = "", fourth, ...rest] = words
	const alpha = numberOf(slashed ?? fourth ?? "1", 1)
	if (
		more.length > 0 ||
		rest.length > 0 ||
		(slashed !== undefined && fourth !== undefined) ||
		alpha === null
	) {
		return null
	}
	const numbers = (x: number, y: number, z: number): Vector | null => {
		const [one, two, three] = [numberOf(first, x), numberOf(second, y), numberOf(third, z)]
		return one === null || two === null || three === null ? null : [one, two, three]
	}
	const as = (notation: ColorNotation, channels: Vector | null) =>
		channels === null ? null : colorOf(notation, channels, alpha)
	/** One written in a notation that isn't offered, as the nearest that is. */
	const near = (notation: ColorNotation, linear: Vector | null) =>
		linear === null
			? null
			: inNotation(
					{
						notation: notation === "p3" ? "oklab" : "p3",
						linear,
						alpha: Math.min(1, Math.max(0, alpha)),
						channels: linear,
					},
					notation,
				)
	switch (name) {
		case "rgb":
			return as("rgb", numbers(255, 255, 255))
		case "hsl":
			return as("hsl", numbers(360, 100, 100))
		case "hwb": {
			const read3 = numbers(360, 100, 100)
			if (read3 === null) {
				return null
			}
			const [h, w, b] = [read3[0], read3[1] / 100, read3[2] / 100]
			const pure = hslToRgb({ h: ((h % 360) + 360) % 360, s: 1, l: 0.5, a: 1 })
			const mixed = (n: number) => (w + b >= 1 ? w / (w + b) : (n / 255) * (1 - w - b) + w)
			return near("hsl", fromGamut([mixed(pure.r), mixed(pure.g), mixed(pure.b)], "srgb"))
		}
		case "oklab": {
			const lab = numbers(1, 0.4, 0.4)
			return as("oklab", lab && [lab[0] * 100, lab[1], lab[2]])
		}
		case "oklch": {
			const lch = numbers(1, 0.4, 360)
			return as("oklch", lch && [lch[0] * 100, Math.max(0, lch[1]), lch[2]])
		}
		case "lab": {
			const lab = numbers(100, 125, 125)
			return near("oklab", lab && fromLab(lab))
		}
		case "lch": {
			const lch = numbers(100, 150, 360)
			return near("oklch", lch && fromLab(unpolar(lch)))
		}
		case "color": {
			const rgb = numbers(1, 1, 1)
			if (rgb === null) {
				return null
			}
			if (space === "display-p3") {
				return as("p3", rgb)
			}
			if (space === "srgb") {
				return near(inside(rgb) ? "rgb" : "p3", fromGamut(rgb, "srgb"))
			}
			return space === "srgb-linear" ? near(inside(each(rgb, encode)) ? "rgb" : "p3", rgb) : null
		}
		default:
			return null
	}
}
