import { assert, describe, it } from "vitest"
import { sizedAs, sizingOf } from "../src/design/Layers.ts"
import type { Layer } from "../src/design/Stage.ts"

// How a layer is sized along an axis, read from its CSS and written back: fixed at a size,
// hugging its content, or filling its frame, along the frame's main axis or across it.

const layer = (styles: Record<string, string>, parent: string | null = "row"): Layer => ({
	id: "l",
	kind: "frame",
	page: null,
	parent,
	place: "i",
	name: "l",
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	master: null,
	textStyle: null,
	link: null,
	styles,
})

const row = layer({ display: "flex" }, null)
const column = layer({ display: "flex", "flex-direction": "column" }, null)

describe("a layer's sizing", () => {
	it("reads fixed, hug and fill from its CSS and its frame's direction", () => {
		assert.strictEqual(sizingOf(layer({ width: "120px" }), row, "width"), "fixed")
		assert.strictEqual(sizingOf(layer({ width: "fit-content" }), row, "width"), "hug")
		assert.strictEqual(sizingOf(layer({ "flex-grow": "1" }), row, "width"), "fill")
		// in a column, growing fills the height, and stretching the width
		assert.strictEqual(sizingOf(layer({ "flex-grow": "1" }), column, "height"), "fill")
		assert.strictEqual(sizingOf(layer({ "align-self": "stretch" }), column, "width"), "fill")
		assert.isNull(sizingOf(layer({}), row, "width"))
	})

	it("fills along the main axis by growing, and across it by stretching", () => {
		assert.deepStrictEqual(sizedAs(layer({ width: "120px" }), row, "width", "fill", 120), [
			["width", ""],
			["flex-grow", "1"],
			["flex-basis", "0"],
		])
		assert.deepStrictEqual(sizedAs(layer({ width: "120px" }), column, "width", "fill", 120), [
			["width", ""],
			["align-self", "stretch"],
		])
		// outside a flex box, filling is the whole width
		assert.deepStrictEqual(sizedAs(layer({}, null), undefined, "width", "fill", 80), [
			["width", "100%"],
		])
	})

	it("fixes a layer at the size it is drawn, and undoes filling when it hugs or is fixed", () => {
		assert.deepStrictEqual(sizedAs(layer({ "flex-grow": "1" }), row, "width", "fixed", 211.6), [
			["width", "212px"],
			["flex-grow", ""],
			["flex-basis", ""],
		])
		assert.deepStrictEqual(
			sizedAs(layer({ "align-self": "stretch" }), column, "width", "hug", null),
			[
				["width", "fit-content"],
				["align-self", ""],
			],
		)
		// not yet drawn, and not written in pixels: nothing to fix it at
		assert.deepStrictEqual(sizedAs(layer({}), row, "width", "fixed", null), [])
	})
})
