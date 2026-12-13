import { assert, describe, it } from "vitest"
import { aligned } from "../src/design/Align.ts"

const placed = (
	id: string,
	x: number,
	y: number,
	width: number,
	height: number,
	left = x,
	top = y,
) => ({
	id,
	box: { x, y, width, height },
	styles: { position: "absolute", left: `${left}px`, top: `${top}px` },
	locked: false,
})

describe("lining layers up", () => {
	const a = placed("a", 10, 10, 20, 20)
	const b = placed("b", 50, 40, 40, 10)

	it("lines the left edges, the centers or the right edges up on the outermost", () => {
		assert.deepStrictEqual(aligned([a, b], "left", 1), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "10px" },
		])
		assert.deepStrictEqual(aligned([a, b], "right", 1), [
			{ _tag: "SetStyle", layer: "a", prop: "left", value: "70px" },
		])
		// the span is 10 to 90: each centered on 50
		assert.deepStrictEqual(aligned([a, b], "center", 1), [
			{ _tag: "SetStyle", layer: "a", prop: "left", value: "40px" },
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "30px" },
		])
	})

	it("lines the tops, the middles or the bottoms up, in the canvas's pixels at any zoom", () => {
		assert.deepStrictEqual(aligned([a, b], "bottom", 1), [
			{ _tag: "SetStyle", layer: "a", prop: "top", value: "30px" },
		])
		// drawn at half size, a stage pixel is two of the canvas's
		const small = [placed("a", 10, 10, 20, 20, 100, 100), placed("b", 10, 30, 20, 20, 100, 140)]
		assert.deepStrictEqual(aligned(small, "top", 0.5), [
			{ _tag: "SetStyle", layer: "b", prop: "top", value: "100px" },
		])
	})

	it("moves only what is placed by offsets in pixels and not locked, which still count", () => {
		const flowing = { ...placed("f", 0, 0, 10, 10), styles: {} }
		const locked = { ...placed("l", 100, 0, 10, 10), locked: true }
		assert.deepStrictEqual(aligned([a, flowing, locked], "left", 1), [
			{ _tag: "SetStyle", layer: "a", prop: "left", value: "0px" },
		])
		assert.deepStrictEqual(aligned([a], "left", 1), [])
	})
})
