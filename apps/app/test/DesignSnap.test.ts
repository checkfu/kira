import { assert, describe, it } from "vitest"
import { linesOf, snapped } from "../src/design/Snap.ts"

describe("snapping a carried layer", () => {
	const frame = { x: 0, y: 0, width: 200, height: 400 }
	const beside = { x: 120, y: 50, width: 40, height: 40 }
	const targets = {
		xs: [...linesOf(frame).xs, ...linesOf(beside).xs],
		ys: [...linesOf(frame).ys, ...linesOf(beside).ys],
	}

	it("meets the nearest edge or center within reach, and draws a guide there", () => {
		// its left at 117 is 3 from the other layer's left at 120
		const near = snapped({ x: 117, y: 210, width: 30, height: 30 }, targets, frame)
		assert.strictEqual(near.dx, 3)
		assert.deepStrictEqual(near.guides, [{ x1: 120, y1: 0, x2: 120, y2: 400 }])
		// its center at 98 is 2 from the frame's at 100; its top at 48 is 2 from the other's top
		const both = snapped({ x: 83, y: 48, width: 30, height: 30 }, targets, frame)
		assert.deepStrictEqual([both.dx, both.dy], [2, 2])
		assert.strictEqual(both.guides.length, 2)
	})

	it("moves nothing when nothing is within reach", () => {
		assert.deepStrictEqual(snapped({ x: 30, y: 210, width: 30, height: 30 }, targets, frame), {
			dx: 0,
			dy: 0,
			guides: [],
		})
	})
})
