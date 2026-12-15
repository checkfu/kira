import { assert, describe, it } from "vitest"
import {
	channelTexts,
	colorNotations,
	fitted,
	gamutOf,
	inNotation,
	parseColor,
	pickedIn,
	writeColor,
} from "../src/ui/uicontext/components/canvas/CssColor.ts"
import type { ColorNotation } from "../src/ui/uicontext/components/canvas/CssColor.ts"
import { namedColors } from "../src/ui/uicontext/components/canvas/NamedColors.ts"
import { checkStyle } from "../../../packages/board/src/Canvas.ts"

const read = (css: string) => {
	const color = parseColor(css)
	if (color === null) {
		throw new Error(`not read: ${css}`)
	}
	return color
}
const as = (css: string, notation: ColorNotation) => writeColor(inNotation(read(css), notation))

/** Every mix of these amounts of red, green and blue: the corners and edges of sRGB, and inside it. */
const CUBE = ["00", "01", "20", "80", "c7", "fe", "ff"].flatMap((r, _, all) =>
	all.flatMap((g) => all.map((b) => `#${r}${g}${b}`)),
)

describe("a color as CSS writes it", () => {
	it("is worked out as CSS Color 4 does", () => {
		assert.strictEqual(as("#ff0000", "oklch"), "oklch(62.8% 0.25768 29.23)")
		assert.strictEqual(as("#00ff00", "oklch"), "oklch(86.64% 0.29483 142.5)")
		assert.strictEqual(as("#0000ff", "oklch"), "oklch(45.2% 0.31321 264.05)")
		assert.strictEqual(as("#ff0000", "oklab"), "oklab(62.8% 0.22486 0.12585)")
		assert.strictEqual(as("#ff0000", "p3"), "color(display-p3 0.9175 0.2003 0.1386)")
		assert.strictEqual(as("#ffffff", "oklch"), "oklch(100% 0 0)")
		assert.strictEqual(as("#ffffff", "p3"), "color(display-p3 1 1 1)")
		assert.strictEqual(as("lab(100 0 0)", "hex"), "#FFFFFF")
		assert.strictEqual(as("lab(54.29 80.8 69.89)", "hex"), "#FF0000")
	})

	it("comes back the same from every notation, and stays inside sRGB", () => {
		for (const hex of CUBE) {
			for (const notation of colorNotations) {
				// hsl is written to a tenth, which is finer than a step of red, green or blue
				const written = as(hex, notation)
				assert.strictEqual(as(written, "hex").toLowerCase(), hex, written)
				assert.strictEqual(gamutOf(read(written)), "srgb", written)
				assert.isTrue(checkStyle("background-color", written), written)
			}
		}
	})

	it("is read however it is written", () => {
		for (const [css, hex] of [
			["RebeccaPurple", "#663399"],
			["transparent", "#00000000"],
			["#abc", "#AABBCC"],
			["rgba(255, 0, 0, 0.5)", "#FF000080"],
			["rgb(100% 0% 0% / 50%)", "#FF000080"],
			["hsl(120deg 100% 50%)", "#00FF00"],
			["hsla(0.5turn, 100%, 50%, 1)", "#00FFFF"],
			["hwb(0 100% 0%)", "#FFFFFF"],
			["hwb(120 0% 0%)", "#00FF00"],
			["oklch(0.628 0.2577 29.23)", "#FF0000"],
			["oklch(100% none none)", "#FFFFFF"],
			["color(srgb 1 0 0)", "#FF0000"],
		] as const) {
			assert.strictEqual(as(css, "hex"), hex, css)
		}
		for (const css of [
			"",
			"255",
			"abc",
			"currentcolor",
			"var(--ink)",
			"rgb(1 2)",
			"oklch(a b c)",
			"rgb(1 2 3 / 4 / 5)",
			"color(rec2020 1 0 0)",
		]) {
			assert.isNull(parseColor(css), css)
		}
		assert.strictEqual(namedColors.size, 149)
	})

	it("keeps its own notation and numbers, a grey's hue among them", () => {
		for (const css of [
			"oklch(62% 0.19 250)",
			"oklch(50% 0 250)",
			"oklab(62% 0.1 -0.05 / 0.5)",
			"color(display-p3 1 0.2 0.1)",
			"hsl(210 50% 40%)",
			"rgb(12 34 56 / 0.25)",
		]) {
			assert.strictEqual(writeColor(read(css)), css)
		}
		assert.deepStrictEqual(channelTexts(read("oklch(62% 0.19 250)"), "oklch"), [
			"62",
			"0.19",
			"250",
		])
	})

	it("knows a color outside sRGB, and brings it in with its hue", () => {
		const green = read("color(display-p3 0 1 0)")
		assert.strictEqual(gamutOf(green), "p3")
		assert.strictEqual(gamutOf(read("color(display-p3 0.5 0.5 0.5)")), "srgb")
		for (const n of fitted(green, "srgb")) {
			assert.isTrue(n >= 0 && n <= 1)
		}
		const [, , hue] = channelTexts(inNotation(green, "oklch"), "oklch")
		const [, , kept] = channelTexts(
			inNotation(read(as("color(display-p3 0 1 0)", "hex")), "oklch"),
			"oklch",
		)
		assert.closeTo(Number(kept), Number(hue), 2)
	})

	it("picks in a gamut: what hex can't hold is written as P3, what oklch can stays oklch", () => {
		assert.strictEqual(writeColor(pickedIn("p3", [0, 1, 0], 1, "hex")), "color(display-p3 0 1 0)")
		assert.strictEqual(writeColor(pickedIn("p3", [0.6, 0.6, 0.6], 1, "hex")), "#999999")
		assert.match(writeColor(pickedIn("p3", [0, 1, 0], 0.5, "oklch")), /^oklch\(.* \/ 0\.5\)$/u)
		assert.strictEqual(writeColor(pickedIn("srgb", [1, 0, 0], 1, "hex")), "#FF0000")
	})
})
