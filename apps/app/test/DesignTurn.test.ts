import { assert, describe, it } from "vitest"
import { turned, turnOf } from "../src/design/Turn.ts"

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
