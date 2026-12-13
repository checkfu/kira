import { assert, describe, it } from "vitest"
import { distances } from "../src/design/Measure.ts"

describe("measuring between layers", () => {
	it("says the gap across, level with where they share rows, in the canvas's pixels", () => {
		const from = { x: 0, y: 0, width: 20, height: 20 }
		const to = { x: 50, y: 10, width: 20, height: 20 }
		assert.deepStrictEqual(distances(from, to, 0.5), [
			{ x1: 20, y1: 15, x2: 50, y2: 15, label: "60" },
		])
	})

	it("says the gap down, and both when they share neither", () => {
		const from = { x: 0, y: 0, width: 20, height: 20 }
		assert.deepStrictEqual(distances(from, { x: 5, y: 30, width: 10, height: 10 }, 1), [
			{ x1: 10, y1: 20, x2: 10, y2: 30, label: "10" },
		])
		assert.strictEqual(distances(from, { x: 40, y: 40, width: 10, height: 10 }, 1).length, 2)
	})

	it("says each edge's distance to the frame that holds it, leaving out an edge that touches", () => {
		const frame = { x: 0, y: 0, width: 100, height: 100 }
		const inner = { x: 0, y: 30, width: 40, height: 40 }
		assert.deepStrictEqual(
			distances(inner, frame, 1).map((line) => line.label),
			["60", "30", "30"],
		)
	})
})
