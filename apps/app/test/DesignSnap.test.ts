import { assert, describe, it } from "vitest"
import { edgesSnapped, linesOf, snapped } from "../src/design/Snap.ts"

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

	it("snaps a resized layer by the edges its handle moves, and no others", () => {
		const right = { x: 1, y: 0 } as const
		const corner = { x: 1, y: 1 } as const
		// its right edge, at 197, meets the frame's at 200
		assert.deepStrictEqual(
			edgesSnapped({ x: 167, y: 210, width: 30, height: 30 }, right, targets, frame),
			{ dx: 3, dy: 0, guides: [{ x1: 200, y1: 0, x2: 200, y2: 400 }] },
		)
		// its bottom, at 198, would meet the middle at 200, but the right handle moves no bottom
		assert.strictEqual(
			edgesSnapped({ x: 20, y: 150, width: 30, height: 48 }, right, targets, frame).dy,
			0,
		)
		// the corner moves both: the right edge meets the other layer's left, the bottom its foot
		assert.deepStrictEqual(
			edgesSnapped({ x: 60, y: 40, width: 58, height: 52 }, corner, targets, frame),
			{
				dx: 2,
				dy: -2,
				guides: [
					{ x1: 120, y1: 0, x2: 120, y2: 400 },
					{ x1: 0, y1: 90, x2: 200, y2: 90 },
				],
			},
		)
		// a left edge within reach moves nothing: only the edges the handle carries snap
		assert.deepStrictEqual(
			edgesSnapped({ x: 98, y: 210, width: 10, height: 10 }, right, targets, frame).guides,
			[],
		)
		// pulled by its left handle it is the left edge that meets the middle, and not the right
		assert.deepStrictEqual(
			edgesSnapped({ x: 98, y: 210, width: 99, height: 10 }, { x: -1, y: 0 }, targets, frame),
			{ dx: 2, dy: 0, guides: [{ x1: 100, y1: 0, x2: 100, y2: 400 }] },
		)
	})
})
