import { assert, describe, it } from "vitest"
import {
	inDrawing,
	pathIn,
	pointsOf,
	reshaped,
	withoutPoint,
	withPoint,
} from "../src/design/PathEdit.ts"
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

describe("a point more, a point fewer", () => {
	it("puts a point on a straight stretch where the press came nearest, changing nothing else", () => {
		const line = [at(0, 0), at(24, 0), at(24, 24)]
		const more = withPoint(line, false, { x: 12, y: 3 })
		assert.deepStrictEqual(more, { points: [at(0, 0), at(12, 0), at(24, 0), at(24, 24)], index: 1 })
	})

	it("reaches a closed path's last stretch, back to its first point", () => {
		const triangle = [at(0, 0), at(24, 0), at(0, 24)]
		const more = withPoint(triangle, true, { x: -2, y: 12 })
		assert.strictEqual(more?.index, 3)
		assert.deepStrictEqual(more?.points[3], at(0, 12))
		// open, that stretch isn't there
		assert.notStrictEqual(withPoint(triangle, false, { x: -2, y: 12 })?.index, 3)
	})

	it("leans a point put on a curve the way the curve ran", () => {
		const more = withPoint([at(0, 0, 8, 0), at(24, 0, 8, 0)], false, { x: 12, y: 0 })
		const put = more?.points[1]
		assert.strictEqual(put?.y, 0)
		assert.ok((put?.hx ?? 0) > 0)
		assert.strictEqual(put?.hy, 0)
	})

	it("takes a point away, while enough are left to be a path", () => {
		const line = [at(0, 0), at(10, 0), at(20, 0)]
		assert.deepStrictEqual(withoutPoint(line, false, 1), [at(0, 0), at(20, 0)])
		assert.strictEqual(withoutPoint([at(0, 0), at(10, 0)], false, 0), undefined)
		assert.strictEqual(withoutPoint(line, true, 0), undefined)
		assert.strictEqual(withoutPoint(line, false, 5), undefined)
	})

	it("reads a place on the stage in the drawing's own units, turned or not", () => {
		const drawn = { x: 0, y: 0, width: 20, height: 10 }
		// drawn twice its size, upright
		assert.deepStrictEqual(
			inDrawing(
				{ width: 40, height: 20, turn: 0 },
				{ x: 100, y: 100, width: 40, height: 20 },
				drawn,
				110,
				104,
			),
			{ x: 5, y: 2 },
		)
		// turned a quarter: held in a box 20 by 40, its own right pointing down the stage
		const turned = inDrawing(
			{ width: 40, height: 20, turn: 90 },
			{ x: 100, y: 100, width: 20, height: 40 },
			drawn,
			110,
			130,
		)
		assert.ok(Math.abs((turned?.x ?? 0) - 15) < 1e-9)
		assert.ok(Math.abs((turned?.y ?? 0) - 5) < 1e-9)
	})
})
