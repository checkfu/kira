import { assert, describe, it } from "vitest"
import { proportional } from "../src/design/Ratio.ts"

// A side typed with Keep proportions on takes the other side along, so the layer is the same shape.

describe("keeping a layer's proportions", () => {
	const card = { width: "200px", height: "100px" }

	it("gives the other side the size that keeps the shape", () => {
		assert.deepStrictEqual(proportional(card, "width", "300"), { prop: "height", value: "150px" })
		assert.deepStrictEqual(proportional(card, "width", "301px"), { prop: "height", value: "151px" })
		assert.deepStrictEqual(proportional(card, "height", "50"), { prop: "width", value: "100px" })
	})

	it("leaves a layer whose sides are not both pixels, and what is not a number of them", () => {
		assert.isUndefined(proportional({ width: "200px" }, "width", "300"))
		assert.isUndefined(proportional({ width: "50%", height: "100px" }, "width", "300"))
		assert.isUndefined(proportional({ width: "0px", height: "100px" }, "width", "300"))
		assert.isUndefined(proportional(card, "width", "50%"))
		assert.isUndefined(proportional(card, "width", ""))
	})
})
