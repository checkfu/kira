import { assert, describe, it } from "vitest"
import { carriedTo } from "../src/design/Gaps.ts"
import type { Targets } from "../src/design/Gaps.ts"

const box = (x: number, y = 0, width = 40, height = 40) => ({ x, y, width, height })
// nothing but the layers beside it: the lines they would offer are left out, to see gaps alone
const among = (...beside: Targets["beside"]): Targets => ({
	xs: [],
	ys: [],
	frame: box(0, 0, 1000, 1000),
	beside,
})

describe("a layer carried among others", () => {
	it("goes as far past the last as that is past the one before, and shows both gaps", () => {
		// 20 between the two; carried to 23 past the second
		const to = carriedTo(box(123), among(box(0), box(60)), 1)
		assert.strictEqual(to.dx, -3)
		assert.deepStrictEqual(
			to.gaps.map(({ x1, x2, label }) => [x1, x2, label]),
			[
				[40, 60, "20"],
				[100, 120, "20"],
			],
		)
		// the same before the first of two
		assert.strictEqual(carriedTo(box(38), among(box(100), box(160)), 1).dx, 2)
	})

	it("goes halfway between two, and down a column as across a row", () => {
		const across = carriedTo(box(58), among(box(0), box(120)), 1)
		assert.strictEqual(across.dx, 2)
		assert.lengthOf(across.gaps, 2)
		const down = carriedTo(box(0, 58), among(box(0, 0), box(0, 120)), 1)
		assert.deepStrictEqual([down.dx, down.dy], [0, 2])
		assert.deepStrictEqual(
			down.gaps.map(({ y1, y2 }) => [y1, y2]),
			[
				[40, 60],
				[100, 120],
			],
		)
	})

	it("says a gap in the design's pixels, whatever the zoom", () => {
		const to = carriedTo(box(120), among(box(0), box(60)), 2)
		assert.deepStrictEqual(
			to.gaps.map((gap) => gap.label),
			["10", "10"],
		)
	})

	it("takes no heed of a layer in another row, nor of one it lies over", () => {
		assert.deepStrictEqual(carriedTo(box(123), among(box(0, 300), box(60, 300)), 1), {
			dx: 0,
			dy: 0,
			guides: [],
			gaps: [],
		})
		// a backdrop under the whole row is no neighbor
		const over = carriedTo(box(123), among(box(-50, -50, 900, 900), box(0), box(60)), 1)
		assert.strictEqual(over.dx, -3)
	})

	it("meets a line instead when that is nearer, and equal gaps when they are", () => {
		const lines = { ...among(box(0), box(60)), xs: [124] }
		const near = carriedTo(box(123), lines, 1)
		assert.strictEqual(near.dx, 1)
		assert.lengthOf(near.guides, 1)
		assert.lengthOf(near.gaps, 0)
		const far = carriedTo(box(121), { ...lines, xs: [125] }, 1)
		assert.strictEqual(far.dx, -1)
		assert.lengthOf(far.guides, 0)
	})
})
