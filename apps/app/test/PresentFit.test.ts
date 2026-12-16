import { assert, describe, it } from "vitest"
import { presentScale } from "../src/design/Present.ts"

// How big a frame is shown in a presentation: a small one is raised to fill the window, a wide
// one is brought down to it, and a tall one is fitted across and scrolled down.

const room = { w: 1000, h: 600 }

describe("the scale a frame is presented at", () => {
	it("raises a frame that fits the window until one side meets it", () => {
		assert.strictEqual(presentScale({ w: 380, h: 300 }, room), 2)
		assert.strictEqual(presentScale({ w: 250, h: 600 }, room), 1)
		assert.strictEqual(presentScale({ w: 500, h: 100 }, room), 2)
	})

	it("brings a frame wider than the window down to its width", () => {
		assert.strictEqual(presentScale({ w: 2000, h: 500 }, room), 0.5)
		assert.strictEqual(presentScale({ w: 2000, h: 4000 }, room), 0.5)
	})

	it("fits a frame taller than the window across and leaves it to scroll down", () => {
		assert.strictEqual(presentScale({ w: 500, h: 3000 }, room), 1)
		assert.strictEqual(presentScale({ w: 1000, h: 3000 }, room), 1)
	})

	it("never raises a frame past four times, and keeps a frame with no size as drawn", () => {
		assert.strictEqual(presentScale({ w: 100, h: 50 }, room), 4)
		assert.strictEqual(presentScale({ w: 0, h: 50 }, room), 1)
		assert.strictEqual(presentScale({ w: 100, h: 50 }, { w: 0, h: 0 }), 1)
	})
})
