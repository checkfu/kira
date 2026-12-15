import { assert, describe, it } from "vitest"
import {
	inDrawing,
	pathIn,
	pointsOf,
	reshaped,
	withoutPoint,
	withPoint,
} from "../src/design/PathEdit.ts"
import { handlesAt, placedPoints, pulled, squared, turnedPoint } from "../src/design/PathHandles.ts"
import { pathOf } from "../src/design/Pen.ts"
import { drawnPoints, endUnder } from "../src/design/PenOn.ts"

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

describe("a point's two handles", () => {
	it("are read back parted when they do not mirror each other, and as a pair when they do", () => {
		const parted = [at(0, 0), { ...at(10, 0, 2, 3), ix: -4, iy: 1 }, at(20, 10)]
		const d = pathOf(parted, false)
		assert.strictEqual(d, "M0 0 C0 0 6 1 10 0 C12 3 20 10 20 10")
		assert.deepStrictEqual(pointsOf(d), { points: parted, closed: false })
		// a line, then a curve: no handle on the line's side, so the line stays one
		const mixed = "M0 0 L10 0 C12 3 20 10 20 10"
		assert.strictEqual(pathOf(pointsOf(mixed)?.points ?? [], false), mixed)
		// a closed path's first point comes in by its last step
		const round = [{ ...at(0, 0, 2, 0), ix: 0, iy: 4 }, at(10, 0), at(5, 8)]
		assert.deepStrictEqual(pointsOf(pathOf(round, true)), { points: round, closed: true })
	})

	it("mirror each other as one is pulled, until alt parts them for good", () => {
		const pair = at(5, 5, 2, 0)
		assert.deepStrictEqual(pulled(pair, "out", { x: 0, y: 3 }, false), at(5, 5, 0, 3))
		assert.deepStrictEqual(pulled(pair, "in", { x: -1, y: -3 }, false), at(5, 5, 1, 3))
		const parted = pulled(pair, "out", { x: 0, y: 3 }, true)
		assert.deepStrictEqual(parted, { ...at(5, 5, 0, 3), ix: -2, iy: -0 })
		assert.deepStrictEqual(pulled(parted, "in", { x: -9, y: 1 }, false), {
			...at(5, 5, 0, 3),
			ix: -9,
			iy: 1,
		})
	})

	it("go when a smooth point is made a corner, and lean past its neighbors when it is smooth", () => {
		const line = [at(0, 0), at(12, 0), at(12, 12)]
		assert.deepStrictEqual(turnedPoint(line, false, 1), at(12, 0, 2, 2))
		assert.deepStrictEqual(turnedPoint([at(0, 0), at(12, 0, 2, 2)], false, 1), at(12, 0))
		// parted, with one side straight, it is smooth still
		assert.deepStrictEqual(turnedPoint([{ ...at(1, 1), ix: 3, iy: 0 }], false, 0), at(1, 1))
		assert.isUndefined(turnedPoint(line, false, 7))
	})

	it("are shown where they bend the path: not past an end, nor where there are none", () => {
		const curve = [at(0, 0, 4, 0), at(10, 0, 3, 0), at(20, 0)]
		const sides = (index: number | null, closed = false) =>
			handlesAt(curve, closed, index).map((each) => [each.side, each.x])
		assert.deepStrictEqual(sides(0), [["out", 4]])
		assert.deepStrictEqual(sides(0, true), [
			["in", -4],
			["out", 4],
		])
		assert.deepStrictEqual(sides(1), [
			["in", 7],
			["out", 13],
		])
		assert.deepStrictEqual(sides(2), [])
		assert.deepStrictEqual(sides(null), [])
	})

	it("keep to an eighth of a turn with shift", () => {
		const near = (by: { x: number; y: number }, x: number, y: number) => {
			const to = squared(by)
			assert.closeTo(to.x, x, 1e-9)
			assert.closeTo(to.y, y, 1e-9)
		}
		near({ x: 10, y: 1 }, 10, 0)
		near({ x: 6, y: 4 }, 5, 5)
		near({ x: -1, y: -8 }, 0, -8)
	})
})

describe("a path gone on with", () => {
	const drawn = { x: 0, y: 0, width: 20, height: 10 }
	const lies = {
		layer: "mark",
		box: { x: 100, y: 100, width: 20, height: 40 },
		lie: { width: 40, height: 20, turn: 90 },
	}
	const content = '<svg viewBox="0 0 20 10"><path d="M2 5 C4 8 18 5 18 5"/></svg>'

	it("comes back to the same points from where it lies, turned and scaled", () => {
		const points = [{ ...at(2, 5, 2, 3), ix: 1, iy: 1 }, at(18, 5)]
		const back = drawnPoints(placedPoints(points, drawn, lies), drawn, lies)
		for (const [index, point] of points.entries()) {
			assert.closeTo(back[index]?.x ?? 0, point.x, 1e-9)
			assert.closeTo(back[index]?.y ?? 0, point.y, 1e-9)
			assert.closeTo(back[index]?.hx ?? 0, point.hx, 1e-9)
			assert.closeTo(back[index]?.hy ?? 0, point.hy, 1e-9)
		}
		assert.closeTo(back[0]?.ix ?? 0, 1, 1e-9)
	})

	it("is the open one with an end near the press, that end last", () => {
		// its right points down the stage: its last point is near the foot
		const foot = endUnder({ x: 110, y: 136 }, [lies], () => content, 1)
		assert.closeTo(foot?.points.at(-1)?.y ?? 0, 136, 1e-9)
		const head = endUnder({ x: 110, y: 104 }, [lies], () => content, 1)
		assert.closeTo(head?.points.at(-1)?.y ?? 0, 104, 1e-9)
		// read from the other end, the curve is the same one
		assert.closeTo(head?.points.at(-1)?.ix ?? -(head?.points.at(-1)?.hx ?? 0), -6, 1e-9)
		assert.isUndefined(endUnder({ x: 110, y: 120 }, [lies], () => content, 1))
		const closed = '<svg viewBox="0 0 20 10"><path d="M2 5 L18 5 L9 9 L2 5 Z"/></svg>'
		assert.isUndefined(endUnder({ x: 110, y: 104 }, [lies], () => closed, 1))
	})
})
