import { assert, describe, it } from "vitest"
import { pathIn, pointsOf, reshaped } from "../src/design/PathEdit.ts"
import { pathOf } from "../src/design/Pen.ts"

const at = (x: number, y: number, hx = 0, hy = 0) => ({ x, y, hx, hy })

describe("a drawn path's points", () => {
	it("reads back what the pen wrote: lines, curves, and a closed shape", () => {
		const curve = [at(0, 0), at(10, 0, 2, 3), at(20, 10)]
		assert.deepStrictEqual(pointsOf(pathOf(curve, false)), { points: curve, closed: false })
		const triangle = [at(0, 0), at(10, 0), at(5, 8)]
		assert.deepStrictEqual(pointsOf(pathOf(triangle, true)), { points: triangle, closed: true })
	})

	it("has none for a path the pen couldn't have drawn", () => {
		assert.strictEqual(pointsOf("M0 0 Q1 1 2 2"), undefined)
		assert.strictEqual(pointsOf("M0 0 L1"), undefined)
		assert.strictEqual(pointsOf("L1 1"), undefined)
		assert.strictEqual(pointsOf("M0 0 L1 1 Z L2 2"), undefined)
		assert.strictEqual(
			pathIn('<svg viewBox="0 0 9 9"><path d="M0 0 L1 1"/><path d="M2 2 L3 3"/></svg>'),
			undefined,
		)
	})

	it("fits the drawing around the points moved, saying where its box went", () => {
		const drawn = '<svg viewBox="0 0 20 20" stroke-width="2"><path d="M2 2 L18 2"/></svg>'
		const read = pathIn(drawn)
		assert.deepStrictEqual(read?.points, [at(2, 2), at(18, 2)])
		const moved = reshaped(drawn, [at(2, 2), at(28, 2)], false)
		assert.deepStrictEqual(moved, {
			content: '<svg viewBox="0 0 30 4" stroke-width="2"><path d="M2 2 L28 2"/></svg>',
			box: { x: 0, y: 0, width: 30, height: 4 },
		})
		// a point carried up and left moves the box that way, in the old viewBox's units
		assert.deepStrictEqual(reshaped(drawn, [at(-8, -8), at(18, 2)], false).box, {
			x: -10,
			y: -10,
			width: 30,
			height: 14,
		})
	})
})
