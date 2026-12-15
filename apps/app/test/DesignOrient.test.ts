import { assert, describe, it } from "vitest"
import { oriented } from "../src/design/Orient.ts"

describe("turning and flipping a layer", () => {
	it("turns a quarter clockwise, and back to upright after four", () => {
		assert.deepStrictEqual(oriented({}, "quarter"), [["rotate", "90deg"]])
		assert.deepStrictEqual(oriented({ rotate: "90deg" }, "quarter"), [["rotate", "180deg"]])
		assert.deepStrictEqual(oriented({ rotate: "180deg" }, "quarter"), [["rotate", "-90deg"]])
		assert.deepStrictEqual(oriented({ rotate: "-90deg" }, "quarter"), [["rotate", ""]])
		assert.deepStrictEqual(oriented({ rotate: "0.125turn" }, "quarter"), [["rotate", "135deg"]])
	})

	it("flips across and down, and flipped twice is as it was", () => {
		assert.deepStrictEqual(oriented({}, "across"), [["scale", "-1 1"]])
		assert.deepStrictEqual(oriented({ scale: "-1 1" }, "down"), [["scale", "-1 -1"]])
		assert.deepStrictEqual(oriented({ scale: "-1 1" }, "across"), [["scale", ""]])
		assert.deepStrictEqual(oriented({ scale: "2" }, "across"), [["scale", "-2 2"]])
	})

	it("mirrors a turned layer as it is seen: its turn goes the other way", () => {
		assert.deepStrictEqual(oriented({ rotate: "30deg" }, "across"), [
			["scale", "-1 1"],
			["rotate", "-30deg"],
		])
	})

	it("leaves a scale it can't read alone", () => {
		assert.deepStrictEqual(oriented({ scale: "var(--big)" }, "across"), [])
	})
})
