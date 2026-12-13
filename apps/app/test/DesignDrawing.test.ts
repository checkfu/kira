import { assert, describe, it } from "vitest"
import { lookOf, withLook } from "../src/design/Drawing.ts"

const drawn = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" fill='none' stroke="#18181b"><path d="M0 0h4" fill="red"/></svg>`

describe("a drawing's look", () => {
	it("reads the stroke, its width and the fill off the outermost svg alone", () => {
		assert.deepStrictEqual(lookOf(drawn), { stroke: "#18181b", "stroke-width": "", fill: "none" })
		assert.isUndefined(lookOf("<div></div>"))
	})

	it("sets one on the svg, takes it off, and leaves the shapes inside as they were", () => {
		const thick = withLook(drawn, "stroke-width", "3")
		assert.strictEqual(lookOf(thick)?.["stroke-width"], "3")
		const red = withLook(thick, "stroke", "#ff0000")
		assert.strictEqual(lookOf(red)?.stroke, "#ff0000")
		assert.include(red, '<path d="M0 0h4" fill="red"/>')
		assert.strictEqual(lookOf(withLook(red, "fill", ""))?.fill, "")
		assert.include(withLook(red, "fill", ""), 'viewBox="0 0 4 4"')
	})

	it("refuses anything but a color, a number or a length", () => {
		assert.strictEqual(withLook(drawn, "stroke", 'red" onload="x'), drawn)
		assert.strictEqual(withLook("<p>no</p>", "fill", "red"), "<p>no</p>")
	})
})
