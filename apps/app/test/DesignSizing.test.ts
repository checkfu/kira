import { assert, describe, it } from "vitest"
import { draggedSize } from "../src/design/Resize.ts"
import { sizedAs, SIZINGS, sizingOf } from "../src/design/Layers.ts"
import type { Layer } from "../src/design/Stage.ts"

// How a layer is sized along an axis, read from its CSS and written back: fixed at a size,
// fitting its content, filling its frame or taking a share of it, along the frame's main axis or across it.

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
	it("reads fixed, fit and fill from its CSS and its frame's direction", () => {
		assert.strictEqual(sizingOf(layer({ width: "120px" }), row, "width"), "fixed")
		assert.strictEqual(sizingOf(layer({ width: "fit-content" }), row, "width"), "fit")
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

	it("fixes a layer at the size it is drawn, and undoes filling when it fits or is fixed", () => {
		assert.deepStrictEqual(sizedAs(layer({ "flex-grow": "1" }), row, "width", "fixed", 211.6), [
			["width", "212px"],
			["flex-grow", ""],
			["flex-basis", ""],
		])
		assert.deepStrictEqual(
			sizedAs(layer({ "align-self": "stretch" }), column, "width", "fit", null),
			[
				["width", "fit-content"],
				["align-self", ""],
			],
		)
		assert.deepStrictEqual(
			sizedAs(layer({ "flex-grow": "1" }), row, "width", "relative", 150, 400),
			[
				["width", "37.5%"],
				["flex-grow", ""],
				["flex-basis", ""],
			],
		)
		// not yet drawn, and not written in pixels: nothing to fix it at
		assert.deepStrictEqual(sizedAs(layer({}), row, "width", "fixed", null), [])
	})
})

describe("a layer sized one way, then another", () => {
	type Styles = Readonly<Record<string, string>>
	const merged = (own: Styles, pairs: ReadonlyArray<readonly [string, string]>): Styles =>
		Object.fromEntries(
			Object.entries({ ...own, ...Object.fromEntries(pairs) }).filter(([, value]) => value !== ""),
		)

	it("is read back as what was asked for, from any of them to any other", () => {
		for (const [name, parent] of [
			["row", row],
			["column", column],
			["freeform", layer({}, null)],
		] as const) {
			for (const axis of ["width", "height"] as const) {
				for (const placed of [{}, { position: "absolute", left: "0px", top: "0px" }]) {
					for (const from of SIZINGS) {
						for (const to of SIZINGS) {
							const first = merged(placed, sizedAs(layer(placed), parent, axis, from, 100, 400))
							const then = merged(first, sizedAs(layer(first), parent, axis, to, 100, 400))
							assert.strictEqual(
								sizingOf(layer(then), parent, axis),
								to,
								`${axis} in a ${name}, ${from} to ${to}`,
							)
						}
					}
				}
			}
		}
	})

	it("takes a percentage for a share of its frame, and all of it for filling", () => {
		assert.strictEqual(sizingOf(layer({ width: "50%" }), row, "width"), "relative")
		assert.strictEqual(sizingOf(layer({ width: "100%" }), row, "width"), "fill")
		assert.strictEqual(sizingOf(layer({ width: "20rem" }), row, "width"), null)
		// with no frame measured there is nothing to take a share of
		assert.deepStrictEqual(sizedAs(layer({}), row, "width", "relative", 100, null), [])
	})

	it("fills its frame while it keeps to both edges, and leaves the far one when it stops", () => {
		const inset = layer({ position: "absolute", left: "10px", right: "20px" })
		assert.strictEqual(sizingOf(inset, undefined, "width"), "fill")
		assert.deepStrictEqual(sizedAs(inset, undefined, "width", "fixed", 70), [
			["width", "70px"],
			["right", ""],
		])
	})
})

// SEEN in a browser: a new frame is at least a phone's height. Its bottom side dragged up wrote a
// height its own least height overrode, so nothing moved.
describe("a size dragged by a handle", () => {
	it("is written as the size alone when no limit of the layer's stands in its way", () => {
		assert.deepStrictEqual(draggedSize({}, 120, null), { width: "120px" })
		assert.deepStrictEqual(
			draggedSize({ "min-height": "100px", "max-height": "900px" }, null, 300),
			{
				height: "300px",
			},
		)
	})

	it("moves a least or a most size that would override it to the size dragged to", () => {
		assert.deepStrictEqual(draggedSize({ "min-height": "844px" }, null, 729), {
			height: "729px",
			"min-height": "729px",
		})
		assert.deepStrictEqual(draggedSize({ "max-width": "200px" }, 260, null), {
			width: "260px",
			"max-width": "260px",
		})
	})

	it("leaves a limit not written in pixels as it is", () => {
		assert.deepStrictEqual(draggedSize({ "min-height": "100vh" }, null, 300), { height: "300px" })
	})
})
