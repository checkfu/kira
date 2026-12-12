import { assert, describe, it } from "vitest"
import { FIRST_GRADIENT, readGradient, recolored, writeGradient } from "../src/design/Gradient.ts"

// A gradient is read from the CSS a layer keeps and written back to it: what an agent or a
// paste wrote stays the truth, and anything the editor can't show is left to the CSS field.

describe("a layer's gradient", () => {
	it("reads an angle, sides and stops, placing those written without a place", () => {
		assert.deepStrictEqual(readGradient("linear-gradient(45deg, #fff 10%, rgb(0, 0, 0) 90%)"), {
			angle: 45,
			stops: [
				{ color: "#fff", at: 10 },
				{ color: "rgb(0, 0, 0)", at: 90 },
			],
		})
		assert.deepStrictEqual(readGradient("linear-gradient(to right, red, var(--brand), blue)"), {
			angle: 90,
			stops: [
				{ color: "red", at: 0 },
				{ color: "var(--brand)", at: 50 },
				{ color: "blue", at: 100 },
			],
		})
	})

	it("leaves anything else to the CSS field", () => {
		assert.isUndefined(readGradient(""))
		assert.isUndefined(readGradient("url(/files/a.png)"))
		assert.isUndefined(readGradient("radial-gradient(red, blue)"))
		assert.isUndefined(readGradient("linear-gradient(red)"))
	})

	it("writes back what it read, and one stop recolored", () => {
		assert.deepStrictEqual(readGradient(writeGradient(FIRST_GRADIENT)), FIRST_GRADIENT)
		assert.strictEqual(
			writeGradient(recolored(FIRST_GRADIENT, 1, "#22aa55")),
			"linear-gradient(180deg, #ffffff 0%, #22aa55 100%)",
		)
	})
})
