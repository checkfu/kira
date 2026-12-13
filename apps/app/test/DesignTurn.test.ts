import { assert, describe, it } from "vitest"
import { along, framed, onStage, turned, turnOf } from "../src/design/Turn.ts"

describe("turning a layer by its handle", () => {
	it("reads how a layer is turned, in degrees", () => {
		assert.strictEqual(turnOf("45deg"), 45)
		assert.strictEqual(turnOf("0.25turn"), 90)
		assert.strictEqual(turnOf(undefined), 0)
		assert.strictEqual(turnOf("sideways"), 0)
	})

	it("turns by the angle from the middle to the pointer, from where it was", () => {
		// the handle 100 above the middle, carried 100 right and 100 down: a quarter turn
		assert.strictEqual(turned(0, 100, 100, 100, false), 90)
		assert.strictEqual(turned(30, 100, 100, 100, false), 120)
		// carried right only, a little: about 45 degrees at the same height
		assert.strictEqual(turned(0, 100, 100, 0, false), 45)
	})

	it("stays within one turn either way, and goes by 15 with shift", () => {
		assert.strictEqual(turned(170, 100, 100, 100, false), -100)
		assert.strictEqual(turned(0, 100, 100, 0, true), 45)
		assert.strictEqual(turned(0, 100, 40, 0, true), 15)
	})
})

const near = (got: number, want: number) =>
	assert.ok(Math.abs(got - want) < 1e-9, `${got} is not ${want}`)

describe("a turned layer's own sides", () => {
	it("says a move across the stage along the layer's sides", () => {
		// turned a quarter clockwise, its own right points down the stage
		const by = along({ turn: 90 }, 0, 10)
		near(by.dx, 10)
		near(by.dy, 0)
		assert.deepStrictEqual(along({ turn: 0 }, 3, 4), { dx: 3, dy: 4 })
	})

	it("puts a place in the layer back on the stage, about its middle", () => {
		const at = onStage({ turn: 90 }, { x: 100, y: 100 }, 10, 0)
		near(at.x, 100)
		near(at.y, 110)
	})
})

describe("where a turned layer's handles go", () => {
	it("is its own frame about the middle of its box, turned as it is", () => {
		// 100 by 40 turned a quarter is held in a box 40 by 100
		assert.deepStrictEqual(
			framed({ x: 10, y: 20, width: 40, height: 100 }, { width: 100, height: 40, turn: 90 }),
			{
				x: -20,
				y: 50,
				width: 100,
				height: 40,
				turn: 90,
			},
		)
		assert.deepStrictEqual(framed({ x: 1, y: 2, width: 3, height: 4 }, null), {
			x: 1,
			y: 2,
			width: 3,
			height: 4,
			turn: 0,
		})
	})
})
