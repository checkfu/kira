import { assert, describe, it } from "vitest"
import { draggedSize, resizedBy } from "../src/design/Resize.ts"
import { sizedAs, SIZINGS, sizingOf } from "../src/design/Layers.ts"
import type { Layer } from "../src/design/StageTypes.ts"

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
	opening: false,
	master: null,
	around: false,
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
			["min-width", "0"],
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

	// SEEN building a page: three cards set to fill a row, each with a long line of words, were as
	// wide as their words and ran off the page
	it("takes its share of a row however long its words are, and keeps a least width of its own", () => {
		const filled = layer({ "flex-grow": "1", "flex-basis": "0", "min-width": "0" })
		for (const other of ["fit", "fixed", "relative"] as const) {
			assert.deepInclude(sizedAs(filled, row, "width", other, 120, 400), ["min-width", ""], other)
		}
		const typed = layer({ "min-width": "80px" })
		for (const sizing of SIZINGS) {
			const set = sizedAs(typed, row, "width", sizing, 120, 400).map(([prop]) => prop)
			assert.notInclude(set, "min-width", sizing)
		}
		// down a column that fits what it holds, a layer with no least height would have none at all
		assert.notDeepInclude(sizedAs(layer({}), column, "height", "fill", 40), ["min-height", "0"])
	})

	it("is drawn at the size fixed on it however little room its frame has, and shrinks again after", () => {
		const held = layer({ width: "400px", "flex-shrink": "0" })
		assert.deepStrictEqual(sizedAs(layer({ width: "400px" }), row, "width", "fixed", 290), [
			["width", "400px"],
			["flex-grow", ""],
			["flex-basis", ""],
			["flex-shrink", "0"],
		])
		assert.deepInclude(sizedAs(held, row, "width", "fit", 400), ["flex-shrink", ""])
		assert.deepInclude(sizedAs(held, row, "width", "fill", 400), ["flex-shrink", ""])
		// a frame shrinks its layers only the way it lays them, and one placed in it not at all
		const placed = layer({ width: "400px", position: "absolute" })
		assert.notDeepInclude(sizedAs(held, column, "width", "fixed", 400), ["flex-shrink", "0"])
		assert.deepStrictEqual(sizedAs(placed, row, "width", "fixed", 400), [["width", "400px"]])
		// pulled wider by its side, it goes with the pointer
		const pulled = resizedBy(
			[{ ...row, id: "row" }, layer({ width: "400px" })],
			[{ layer: "l", width: 290, height: 20 }],
			"width",
			10,
		)
		assert.deepInclude(pulled[0]?.styles, { width: "410px", "flex-shrink": "0" })
	})

	it("keeps the size of a frame with nothing in it when it fits, until it holds a layer", () => {
		const padded = layer({ width: "100px", "padding-left": "10px", "border-right-width": "2px" })
		// what CSS keeps for an empty box is the size of its content: the padding is added to it
		assert.deepInclude(sizedAs(padded, row, "width", "fit", 100, null, true), [
			"contain-intrinsic-width",
			"88px",
		])
		assert.deepInclude(sizedAs(layer({}), column, "height", "fit", 40.4, null, true), [
			"contain-intrinsic-height",
			"40px",
		])
		// with a layer in it, it fits that, and keeps nothing from before
		const kept = layer({ width: "fit-content", "contain-intrinsic-width": "88px" })
		assert.deepInclude(sizedAs(kept, row, "width", "fit", 30), ["contain-intrinsic-width", ""])
		assert.deepInclude(sizedAs(kept, row, "width", "fixed", 100), ["contain-intrinsic-width", ""])
		assert.isUndefined(
			sizedAs(layer({}), row, "width", "fit", 30).find(([prop]) => prop.startsWith("contain")),
		)
	})

	it("fixes a layer drawn with no size at one that can be seen", () => {
		assert.deepInclude(sizedAs(layer({ width: "fit-content" }), row, "width", "fixed", 0), [
			"width",
			"100px",
		])
	})

	it("fixes a layer at the size it is drawn, and undoes filling when it fits or is fixed", () => {
		assert.deepStrictEqual(sizedAs(layer({ "flex-grow": "1" }), row, "width", "fixed", 211.6), [
			["width", "212px"],
			["flex-grow", ""],
			["flex-basis", ""],
			["flex-shrink", "0"],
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

	it("is read back as a share when it takes all of a frame that lays it out, as after filling it", () => {
		for (const parent of [row, column]) {
			for (const axis of ["width", "height"] as const) {
				const filled = merged({}, sizedAs(layer({}), parent, axis, "fill", 100, 400))
				const then = merged(filled, sizedAs(layer(filled), parent, axis, "relative", 400, 400))
				assert.strictEqual(then[axis], "100%")
				assert.strictEqual(sizingOf(layer(then), parent, axis), "relative")
			}
		}
	})

	it("takes a percentage for a share of its frame, and all of a freeform one for filling it", () => {
		assert.strictEqual(sizingOf(layer({ width: "50%" }), row, "width"), "relative")
		assert.strictEqual(sizingOf(layer({ width: "100%" }), row, "width"), "relative")
		// there, filling is written so: the two are one
		assert.strictEqual(sizingOf(layer({ width: "100%" }), layer({}, null), "width"), "fill")
		assert.strictEqual(
			sizingOf(layer({ position: "absolute", width: "100%" }), row, "width"),
			"fill",
		)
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
