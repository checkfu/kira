import { assert, describe, it } from "vitest"
import { pinchBetween, touchedHandle } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// Two fingers on a touch screen: what the canvas is told they did between two moments. What the
// canvas makes of it (the zoom, the pan) is in WhiteboardCanvas.test.ts.

describe("two fingers on the canvas", () => {
	const was = [
		{ x: 160, y: 500 },
		{ x: 230, y: 500 },
	] as const

	it("say how much further apart they are, about their middle", () => {
		assert.deepStrictEqual(
			pinchBetween(was, [
				{ x: 125, y: 500 },
				{ x: 265, y: 500 },
			]),
			{ x: 195, y: 500, scale: 2, dx: 0, dy: 0 },
		)
	})

	it("say how far their middle moved when they move together: a pan, no zoom", () => {
		assert.deepStrictEqual(
			pinchBetween(was, [
				{ x: 180, y: 520 },
				{ x: 250, y: 520 },
			]),
			{ x: 215, y: 520, scale: 1, dx: 20, dy: 20 },
		)
	})

	it("have nothing to scale by when both are on one spot", () => {
		const spot = [
			{ x: 5, y: 5 },
			{ x: 5, y: 5 },
		] as const
		assert.strictEqual(
			pinchBetween(spot, [
				{ x: 0, y: 5 },
				{ x: 10, y: 5 },
			]).scale,
			1,
		)
	})
})

// A corner handle is a few pixels wide. A pointer hits it; a finger lands near it.
describe("a finger near a corner handle", () => {
	const handles = [
		{ name: "nw", x: 120, y: 520 },
		{ name: "se", x: 260, y: 620 },
		{ name: "rotate", x: 267, y: 627 },
		{ name: "e", x: 260, y: 570 },
	]

	it("takes hold of the corner from just inside the shape, where it would have moved it", () => {
		assert.strictEqual(touchedHandle({ x: 254, y: 614 }, null, handles), "se")
	})

	it("takes the corner over the turn handle when it is close to the corner", () => {
		assert.strictEqual(touchedHandle({ x: 263, y: 623 }, "rotate", handles), "se")
	})

	it("leaves the turn handle its touches further out", () => {
		// the turn handle's own middle
		assert.strictEqual(touchedHandle({ x: 267, y: 627 }, "rotate", handles), "rotate")
		assert.strictEqual(touchedHandle({ x: 274, y: 634 }, "rotate", handles), "rotate")
	})

	it("takes the nearer of two corners", () => {
		const close = [
			{ name: "nw", x: 100, y: 100 },
			{ name: "ne", x: 116, y: 100 },
		]
		assert.strictEqual(touchedHandle({ x: 110, y: 100 }, null, close), "ne")
	})

	it("changes nothing away from a corner: an edge stays an edge, the shape stays the shape", () => {
		assert.strictEqual(touchedHandle({ x: 260, y: 570 }, "e", handles), "e")
		assert.strictEqual(touchedHandle({ x: 190, y: 570 }, null, handles), null)
	})
})
