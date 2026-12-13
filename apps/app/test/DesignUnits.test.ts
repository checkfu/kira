import { assert, describe, it } from "vitest"
import { withUnit } from "../src/design/Units.ts"

// A number typed alone where CSS wants a length: what a designer means by it.

describe("a number typed alone in a style field", () => {
	it("is pixels where the property is a length", () => {
		const rows: ReadonlyArray<readonly [string, string, string]> = [
			["font-size", "56", "56px"],
			["width", "320", "320px"],
			["max-height", "12.5", "12.5px"],
			["row-gap", "24", "24px"],
			["padding-left", "16", "16px"],
			["border-top-left-radius", "8", "8px"],
			["letter-spacing", "-0.5", "-0.5px"],
			["left", ".5", ".5px"],
			["top", "0", "0"],
		]
		for (const [prop, typed, kept] of rows) {
			assert.strictEqual(withUnit(prop, typed), kept, prop)
		}
	})

	it("is degrees for a turn", () => {
		assert.strictEqual(withUnit("rotate", "45"), "45deg")
	})

	it("stays a number where the property takes one", () => {
		for (const prop of ["line-height", "opacity", "flex-grow", "font-weight", "z-index"]) {
			assert.strictEqual(withUnit(prop, "2"), "2", prop)
		}
	})

	it("leaves what already says its unit, or is not a number", () => {
		for (const typed of [
			"56px",
			"2rem",
			"50%",
			"auto",
			"calc(100% - 8px)",
			"var(--gap)",
			"",
			"12 24",
		]) {
			assert.strictEqual(withUnit("width", typed), typed, typed)
		}
	})
})
