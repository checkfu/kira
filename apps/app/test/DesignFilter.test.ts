import { checkStyle } from "@kira/board/Canvas"
import { assert, describe, it } from "vitest"
import { FILTER_KINDS, firstFilter, readFilters, writeFilters } from "../src/design/Filter.ts"

const rows = (css: string) =>
	readFilters(css).map((filter) =>
		filter._tag === "Css" ? filter.css : `${filter.shape.word} ${filter.amount}`,
	)

describe("a layer's filters", () => {
	it("reads each function in its order, in the unit it is shown in", () => {
		assert.deepStrictEqual(rows("blur(4px) saturate(120%)"), ["Blur 4", "Saturate 120"])
		assert.deepStrictEqual(rows("brightness(1.2) hue-rotate(0.25turn) grayscale() blur(0)"), [
			"Brightness 120",
			"Hue rotate 90",
			"Grayscale 100",
			"Blur 0",
		])
		assert.deepStrictEqual(rows("none"), [])
		assert.deepStrictEqual(rows(""), [])
	})

	it("keeps what it has no fields for, in its place, as it was written", () => {
		const css = "blur(4px) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5)) blur(1em) sepia(40%)"
		assert.deepStrictEqual(rows(css), [
			"Blur 4",
			"drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5))",
			"blur(1em)",
			"Sepia 40",
		])
		assert.strictEqual(writeFilters(readFilters(css)), css)
	})

	it("hides each kind by an amount that changes nothing, and brings it back as it was", () => {
		for (const shape of FILTER_KINDS) {
			const hidden = [{ ...firstFilter(shape), hidden: true }]
			const css = writeFilters(hidden)
			assert.isTrue(checkStyle("filter", css), css)
			assert.deepStrictEqual(readFilters(css), hidden, css)
		}
		assert.strictEqual(
			writeFilters([
				{ ...firstFilter(FILTER_KINDS[1]), hidden: true },
				{ ...firstFilter(FILTER_KINDS[0]), hidden: true },
			]),
			"brightness(calc(100% + 0 * 120%)) blur(calc(0 * 4px))",
		)
	})
})
