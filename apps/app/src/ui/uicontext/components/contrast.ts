// WCAG contrast between two six-digit hex colors. Host-free, so a theme, a theme's spec sheet and a
// build script measure the same way.

import { hslToRgb, parseHex, rgbToHsl, toHex6 } from "./canvas/Color.ts"

const HEX = /^#[0-9a-f]{6}$/iu

const channel = (v: number) => {
	const s = v / 255
	return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

const luminance = (hex: string) => {
	const n = Number.parseInt(hex.slice(1), 16)
	return (
		0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
	)
}

/** The WCAG contrast ratio of two six-digit hex colors, from 1 to 21. */
export const contrastRatio = (a: string, b: string): number => {
	if (!HEX.test(a) || !HEX.test(b)) {
		throw new Error(`contrastRatio takes six-digit hex colors, not ${a} and ${b}.`)
	}
	const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number]
	return (hi + 0.05) / (lo + 0.05)
}

/** The WCAG level text at this ratio reaches: AAA at 7, AA at 4.5. */
export const contrastLevel = (ratio: number): "AAA" | "AA" | "Fail" =>
	ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : "Fail"

/** A ratio as people read it: 4.6:1, never rounded up to a pass. */
export const formatContrast = (ratio: number) => `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`

/**
 * The shade of `fg` nearest to it that reaches `ratio` on `bg`: same hue and saturation, darker or
 * lighter, whichever needs the smaller step. Null when neither black nor white gets there.
 */
export const readableShade = (fg: string, bg: string, ratio: number): string | null => {
	const c = parseHex(fg)
	if (c === null || !HEX.test(bg)) {
		return null
	}
	if (contrastRatio(toHex6(c), bg) >= ratio) {
		return toHex6(c)
	}
	const { h, s, l } = rgbToHsl(c)
	const at = (x: number) => toHex6(hslToRgb({ h, s, l: x, a: 1 }))
	const passes = (x: number) => contrastRatio(at(x), bg) >= ratio
	const reach = (end: number) => {
		if (!passes(end)) {
			return null
		}
		// the passing lightness closest to the color's own
		let [lo, hi] = [l, end]
		for (let i = 0; i < 24; i++) {
			const mid = (lo + hi) / 2
			if (passes(mid)) {
				hi = mid
			} else {
				lo = mid
			}
		}
		return hi
	}
	const options = [reach(0), reach(1)]
		.filter((x): x is number => x !== null)
		.toSorted((a, b) => Math.abs(a - l) - Math.abs(b - l))
	return options[0] === undefined ? null : at(options[0])
}
