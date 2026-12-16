import { assert, describe, it } from "vitest"
import { aligned, heldByFrame, spread, tidied } from "../src/design/Align.ts"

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

describe("spreading layers out", () => {
	it("leaves the same gap between each two, the outermost staying put", () => {
		// 0..10, 14..24, 90..100: 70 of gap between three, 35 each
		const layers = [
			placed("c", 90, 0, 10, 10),
			placed("a", 0, 0, 10, 10),
			placed("b", 14, 0, 10, 10),
		]
		assert.deepStrictEqual(spread(layers, "across", 1), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "45px" },
		])
		assert.deepStrictEqual(spread(layers.slice(0, 2), "across", 1), [])
	})

	it("spreads down the column, in the canvas's pixels", () => {
		const layers = [
			placed("a", 0, 0, 10, 10, 0, 0),
			placed("b", 0, 12, 10, 10, 0, 24),
			placed("c", 0, 40, 10, 10, 0, 80),
		]
		// at half size the middle one goes from 12 to 20 on the stage: 16 more in the canvas
		assert.deepStrictEqual(spread(layers, "down", 0.5), [
			{ _tag: "SetStyle", layer: "b", prop: "top", value: "40px" },
		])
	})
})

const flowing = (id: string) => ({ ...placed(id, 0, 0, 10, 10), styles: {} })

// SEEN in a browser: two texts in a frame that lays them out, picked together; every Align button
// did nothing and said nothing.
describe("layers their frame lays out", () => {
	it("are held by it: none of them can be moved by an offset", () => {
		assert.isTrue(heldByFrame([flowing("a"), flowing("b")], "left"))
		assert.isTrue(heldByFrame([flowing("a"), flowing("b")], "down"))
		// one placed by offsets can move, so lining up is not held
		assert.isFalse(heldByFrame([flowing("a"), placed("b", 50, 40, 40, 10)], "top"))
		// locked layers are not held by their frame: they are locked
		assert.isFalse(
			heldByFrame([{ ...placed("a", 0, 0, 10, 10), locked: true }, flowing("b")], "left"),
		)
		// already lined up is not held either
		assert.isFalse(heldByFrame([placed("a", 0, 0, 10, 10), placed("b", 0, 40, 10, 10)], "left"))
	})
})

describe("tidying layers up", () => {
	it("sets a loose row evenly apart, tops together, at the gap they keep on average", () => {
		// gaps of 10 and 30 average 20; the row's top is the highest of them, -2
		const row = [placed("a", 0, 0, 20, 20), placed("b", 30, 3, 20, 20), placed("c", 80, -2, 20, 20)]
		assert.deepStrictEqual(tidied(row, 1), [
			{ _tag: "SetStyle", layer: "a", prop: "top", value: "-2px" },
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "40px" },
			{ _tag: "SetStyle", layer: "b", prop: "top", value: "-2px" },
		])
	})

	it("reads rows from where layers lie, and stacks the rows at the same gap", () => {
		// the gaps are 10 and 20 along the rows and 30 between them: they average 20
		const grid = [
			placed("a", 0, 0, 20, 20),
			placed("b", 30, 0, 20, 20),
			placed("c", 0, 50, 20, 20),
			placed("d", 40, 50, 20, 20),
		]
		assert.deepStrictEqual(tidied(grid, 1), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "40px" },
			{ _tag: "SetStyle", layer: "c", prop: "top", value: "40px" },
			{ _tag: "SetStyle", layer: "d", prop: "top", value: "40px" },
		])
	})

	it("keeps the order a row reads in, whatever order the layers were picked in", () => {
		const row = [placed("c", 80, 0, 20, 20), placed("a", 0, 0, 20, 20), placed("b", 30, 0, 20, 20)]
		assert.deepStrictEqual(tidied(row, 1), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "40px" },
		])
	})

	it("uses a gap of 16 canvas pixels when no two layers have room between them to learn one from", () => {
		const overlapping = [placed("a", 0, 0, 20, 20), placed("b", 10, 0, 20, 20)]
		assert.deepStrictEqual(tidied(overlapping, 1), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "36px" },
		])
		// drawn at half size: 8 stage pixels are 16 of the canvas's
		const small = [placed("a", 0, 0, 10, 10, 0, 0), placed("b", 5, 0, 10, 10, 10, 0)]
		assert.deepStrictEqual(tidied(small, 0.5), [
			{ _tag: "SetStyle", layer: "b", prop: "left", value: "36px" },
		])
	})

	it("moves only what is placed by offsets and not locked, which still count; one layer tidies with nothing", () => {
		const flowing = { ...placed("f", 0, 0, 20, 20), styles: {} }
		const locked = { ...placed("l", 100, 0, 20, 20), locked: true }
		const free = placed("p", 30, 0, 20, 20)
		// gaps 10 and 50 average 30: f stays at 0, p goes to 50, l is already at 100
		assert.deepStrictEqual(tidied([flowing, free, locked], 1), [
			{ _tag: "SetStyle", layer: "p", prop: "left", value: "50px" },
		])
		assert.deepStrictEqual(tidied([free], 1), [])
	})
})
