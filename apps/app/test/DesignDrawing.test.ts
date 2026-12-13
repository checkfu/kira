import { assert, describe, it } from "vitest"
import { lookOf, refitted, viewBoxOf, withLook, withStrokeWidth } from "../src/design/Drawing.ts"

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

describe("room for a drawing's stroke", () => {
	const drawn = '<svg viewBox="0 0 20 10" stroke-width="2"><path d="M2 2h16"/></svg>'

	it("grows the viewBox by half the stroke's change on every side, and back again", () => {
		const wide = withStrokeWidth(drawn, "8")
		assert.strictEqual(wide.by, 3)
		assert.deepStrictEqual(viewBoxOf(wide.content), { x: -3, y: -3, width: 26, height: 16 })
		const back = withStrokeWidth(wide.content, "2")
		assert.strictEqual(back.by, -3)
		assert.strictEqual(back.content, drawn)
	})

	it("leaves the viewBox alone when the width can't be read, or there is none", () => {
		assert.deepStrictEqual(withStrokeWidth(drawn, "thick"), {
			content: '<svg viewBox="0 0 20 10" stroke-width="thick"><path d="M2 2h16"/></svg>',
			by: 0,
		})
		assert.strictEqual(withStrokeWidth("<svg><path/></svg>", "6").by, 0)
		assert.strictEqual(viewBoxOf('<svg viewBox="0 0 0 5"/>'), undefined)
	})
})

describe("fitting a drawing's layer to its new viewBox", () => {
	const layer = {
		id: "d",
		content: '<svg viewBox="0 0 20 10"><path d="M0 0h20"/></svg>',
		styles: { position: "absolute", left: "100px", top: "50px", width: "40px", height: "20px" },
	}

	it("sizes and places the layer at the same scale, the part that stayed in place", () => {
		// drawn at twice its units: grown 3 on every side is 6 pixels
		assert.deepStrictEqual(refitted(layer, "<svg/>", { x: -3, y: -3, width: 26, height: 16 }), [
			{ _tag: "SetLayer", layer: "d", slot: "content", value: "<svg/>" },
			{ _tag: "SetStyle", layer: "d", prop: "width", value: "52px" },
			{ _tag: "SetStyle", layer: "d", prop: "left", value: "94px" },
			{ _tag: "SetStyle", layer: "d", prop: "height", value: "32px" },
			{ _tag: "SetStyle", layer: "d", prop: "top", value: "44px" },
		])
	})

	it("leaves what didn't change, and sizes not in pixels", () => {
		assert.deepStrictEqual(
			refitted(layer, layer.content, { x: 0, y: 0, width: 20, height: 10 }),
			[],
		)
		const flowing = { ...layer, styles: { width: "50%" } }
		assert.deepStrictEqual(refitted(flowing, "<svg/>", { x: -1, y: -1, width: 22, height: 12 }), [
			{ _tag: "SetLayer", layer: "d", slot: "content", value: "<svg/>" },
		])
	})
})
