import { assert, describe, it } from "vitest"
import { gathered, sidesOf, withUnit } from "../src/design/Units.ts"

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
			["border-top-width", "1", "1px"],
			["outline-width", "2", "2px"],
		]
		for (const [prop, typed, kept] of rows) {
			assert.strictEqual(withUnit(prop, typed), kept, prop)
		}
	})

	it("is pixels for a line height too tall to be a multiple of its letters", () => {
		assert.strictEqual(withUnit("line-height", "24"), "24px")
		assert.strictEqual(withUnit("line-height", "1.5"), "1.5")
		assert.strictEqual(withUnit("line-height", "4"), "4")
	})

	it("is degrees for a turn", () => {
		assert.strictEqual(withUnit("rotate", "45"), "45deg")
	})

	it("stays a number where the property takes one", () => {
		// an opacity is typed as a percentage: see DesignClamp.test.ts
		for (const prop of ["line-height", "flex-grow", "font-weight", "z-index"]) {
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

const FOUR = ["padding-top", "padding-right", "padding-bottom", "padding-left"]

describe("a field over each side", () => {
	it("spreads what is typed over the sides as CSS writes it", () => {
		const rows: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
			["8", ["8", "8", "8", "8"]],
			["8 16", ["8", "16", "8", "16"]],
			["8 16 4", ["8", "16", "4", "16"]],
			["8px 16px 4px 2px", ["8px", "16px", "4px", "2px"]],
			["  8   16 ", ["8", "16", "8", "16"]],
			["", ["", "", "", ""]],
		]
		for (const [typed, sides] of rows) {
			assert.deepStrictEqual(sidesOf(FOUR, typed), sides, typed)
		}
		// a gap is a row's then a column's
		assert.deepStrictEqual(sidesOf(["row-gap", "column-gap"], "8 16"), ["8", "16"])
		// a value with spaces in its parentheses is one value
		assert.deepStrictEqual(sidesOf(["border-top-color", "x", "y", "z"], "rgb(0 0 0)"), [
			"rgb(0 0 0)",
			"rgb(0 0 0)",
			"rgb(0 0 0)",
			"rgb(0 0 0)",
		])
		// more words than sides, or one property, is the value as typed
		assert.deepStrictEqual(sidesOf(FOUR, "1 2 3 4 5"), [
			"1 2 3 4 5",
			"1 2 3 4 5",
			"1 2 3 4 5",
			"1 2 3 4 5",
		])
		assert.deepStrictEqual(sidesOf(["font-family"], "Georgia, serif"), ["Georgia, serif"])
	})

	it("shows the sides as the shortest CSS that writes them", () => {
		const rows: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
			[["8px", "8px", "8px", "8px"], "8px"],
			[["8px", "16px", "8px", "16px"], "8px 16px"],
			[["8px", "16px", "4px", "16px"], "8px 16px 4px"],
			[["8px", "16px", "4px", "2px"], "8px 16px 4px 2px"],
			[["", "", "", ""], ""],
			// a side not set is not shown as a value
			[["8px", "", "8px", ""], ""],
			[["8px", "16px"], "8px 16px"],
			[["8px", "8px"], "8px"],
		]
		for (const [sides, shown] of rows) {
			assert.strictEqual(gathered(sides), shown, sides.join(","))
		}
	})
})
