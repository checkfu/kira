import { assert, describe, it } from "vitest"
import { aimedWhere } from "../src/design/Stage.ts"

// What a layer carried on the canvas and let go over another asks.

const frame = (part: number) => aimedWhere({ frame: true, part, holds: false })
const other = (part: number) => aimedWhere({ frame: false, part, holds: false })

describe("a layer let go on the canvas", () => {
	it("goes inside a frame over its middle, and beside it over its outer quarters", () => {
		assert.strictEqual(frame(0.1), "before")
		assert.strictEqual(frame(0.5), "inside")
		assert.strictEqual(frame(0.9), "after")
	})

	it("goes beside anything that is not a frame, on the nearer side", () => {
		assert.strictEqual(other(0.1), "before")
		assert.strictEqual(other(0.4), "before")
		assert.strictEqual(other(0.6), "after")
	})

	// A shape carried a short way inside its own frame and let go over that frame's top or
	// bottom quarter was put beside the frame, out on the page.
	it("stays inside a frame that holds it, wherever over that frame it is let go", () => {
		for (const part of [0, 0.1, 0.24, 0.5, 0.76, 0.9, 1]) {
			assert.strictEqual(aimedWhere({ frame: true, part, holds: true }), "inside")
		}
	})
})
