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
