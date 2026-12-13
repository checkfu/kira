import { assert, describe, it } from "vitest"
import { pinchBetween } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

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
