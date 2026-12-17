import { assert, describe, it } from "vitest"
import { spacedTo, spacingOf, zonesOf } from "../src/design/Spacing.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// The spaces of a flex frame that are dragged on the canvas: where each is, and what a pull makes
// of it.

const layer = (id: string, styles: Layer["styles"], parent: string | null): Layer => ({
	id,
	kind: "frame",
	name: id,
	page: "p",
	parent,
	place: "a0",
	styles,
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
})

const spot = (id: string, left: number, top: number, width: number, height: number) => ({
	layer: id,
	left,
	top,
	width,
	height,
	wide: false,
	tall: false,
	slot: null,
})

const row = {
	display: "flex",
	"column-gap": "10px",
	"padding-left": "20px",
	"padding-top": "8px",
}
// a border of 1 all round: what is in it is measured from inside that
const held = {
	frame: "f",
	width: 202,
	height: 102,
	inner: { width: 200, height: 100 },
	spots: [spot("a", 20, 8, 40, 30), spot("b", 70, 8, 40, 30), spot("badge", 190, 0, 10, 10)],
}
const layers = [
	layer("f", row, null),
	layer("a", {}, "f"),
	layer("b", {}, "f"),
	layer("badge", { position: "absolute" }, "f"),
]
const pull = { dx: 0, dy: 0, alt: false, shift: false, zoom: 1 }

describe("a flex frame's spaces", () => {
	it("is between the layers it lays out and inside each edge, leaving out an absolute one", () => {
		const zones = zonesOf(layer("f", row, null), layers, held)
		assert.deepStrictEqual(
			zones.map((zone) => zone.key),
			["gap:0", "top", "right", "bottom", "left"],
		)
		const at = (key: string) => {
			const { x, y, width, height } = zones.find((zone) => zone.key === key) ?? {}
			return { x, y, width, height }
		}
		assert.deepStrictEqual(at("gap:0"), { x: 61, y: 9, width: 10, height: 92 })
		assert.deepStrictEqual(at("left"), { x: 1, y: 9, width: 20, height: 92 })
		assert.deepStrictEqual(at("right"), { x: 201, y: 9, width: 0, height: 92 })
	})

	it("is none for a frame that is not flex, or one measured before another was picked", () => {
		assert.deepStrictEqual(zonesOf(layer("f", {}, null), layers, held), [])
		assert.deepStrictEqual(zonesOf(layer("g", row, null), layers, held), [])
	})

	it("has no gap to drag where its layers are spread out, nor a space said in percent", () => {
		const spread = { ...row, "justify-content": "space-between", "padding-left": "5%" }
		assert.deepStrictEqual(
			zonesOf(layer("f", spread, null), layers, held).map((zone) => zone.key),
			["top", "right", "bottom"],
		)
		assert.isNull(spacingOf(spread, "left"))
	})

	it("grows a gap along the frame, whichever way it runs", () => {
		assert.deepStrictEqual(spacedTo(row, "gap", { ...pull, dx: 5, dy: 90 }).styles, {
			"row-gap": "15px",
			"column-gap": "15px",
		})
		const column = { ...row, "flex-direction": "column", "row-gap": "4px" }
		assert.deepStrictEqual(spacedTo(column, "gap", { ...pull, dx: 90, dy: 9.6 }).styles, {
			"row-gap": "14px",
			"column-gap": "14px",
		})
	})

	it("grows a padding in from its edge, never under nothing", () => {
		assert.deepStrictEqual(spacedTo(row, "right", { ...pull, dx: -30 }).styles, {
			"padding-right": "30px",
		})
		assert.deepStrictEqual(spacedTo(row, "left", { ...pull, dx: -300 }).styles, {
			"padding-left": "0px",
		})
	})

	it("sets the opposite side too with alt, and all four with shift", () => {
		assert.deepStrictEqual(spacedTo(row, "left", { ...pull, dx: 20, alt: true }).styles, {
			"padding-left": "40px",
			"padding-right": "40px",
		})
		assert.deepStrictEqual(spacedTo(row, "left", { ...pull, dx: 20, shift: true }).styles, {
			"padding-top": "40px",
			"padding-right": "40px",
			"padding-bottom": "40px",
			"padding-left": "40px",
		})
	})

	it("is drawn to another space's value when it comes near on the screen", () => {
		assert.strictEqual(spacedTo(row, "bottom", { ...pull, dy: -9 }).value, 10)
		// seen from close by, the same pull is far from it
		assert.strictEqual(spacedTo(row, "bottom", { ...pull, dy: -15, zoom: 4 }).value, 15)
	})
})
