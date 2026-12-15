import { assert, describe, it } from "vitest"
import { gesturedBy } from "../src/design/Layers.ts"
import { resized, resizedBy, sizeSaid } from "../src/design/Resize.ts"
import type { Began } from "../src/design/Resize.ts"
import type { Layer } from "../src/design/Stage.ts"

// While someone else drags a layer, the others draw it as they drag it; nothing is kept.

const card: Layer = {
	id: "card",
	kind: "frame",
	page: "p",
	parent: null,
	place: "i",
	name: "Card",
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	master: null,
	textStyle: null,
	link: null,
	styles: { width: "100px", color: "red" },
}

describe("a layer someone else is dragging", () => {
	it("is drawn with what they drag it to, over what it holds", () => {
		const drawn = gesturedBy([{ layer: "card", styles: { width: "240px" } }])(card)
		assert.deepStrictEqual(drawn.styles, { width: "240px", color: "red" })
		assert.deepStrictEqual(card.styles, { width: "100px", color: "red" })
	})

	it("is drawn as it is when nobody drags it", () => {
		assert.strictEqual(gesturedBy([{ layer: "other", styles: { width: "1px" } }])(card), card)
		assert.strictEqual(gesturedBy([])(card), card)
	})
})

describe("a layer pulled by a handle", () => {
	const at = (styles: Readonly<Record<string, string>>, id = "card"): Layer => ({
		...card,
		id,
		styles,
	})
	// 100 by 50, its left at 20 and its top at 10
	const began = (more: Partial<Began> = {}): Began => ({
		layer: "card",
		width: 100,
		height: 50,
		turn: 0,
		lies: 0,
		place: { x: 20, y: 10 },
		middle: { x: 70, y: 35 },
		...more,
	})
	const pull = { dx: 0, dy: 0, keep: false, centre: false }
	const placed = at({ position: "absolute", left: "20px", top: "10px" })
	const styles = (layer: Layer, from: Began, more: Parameters<typeof resized>[2]) =>
		resized([layer], [from], more)[0]?.styles

	it("moves the side pulled and keeps the other, its place going with its left or its top", () => {
		assert.deepStrictEqual(styles(placed, began(), { ...pull, edge: "right", dx: 30 }), {
			width: "130px",
		})
		assert.deepStrictEqual(styles(placed, began(), { ...pull, edge: "left", dx: 30 }), {
			width: "70px",
			left: "50px",
		})
		assert.deepStrictEqual(styles(placed, began(), { ...pull, edge: "top-left", dx: -5, dy: -7 }), {
			width: "105px",
			height: "57px",
			left: "15px",
			top: "3px",
		})
		// laid out by its frame: its size alone
		assert.deepStrictEqual(
			styles(at({}), began({ place: null }), { ...pull, edge: "left", dx: 30 }),
			{ width: "70px" },
		)
		// pulled past its other side it is a pixel, and stops there
		assert.deepStrictEqual(styles(placed, began(), { ...pull, edge: "left", dx: 400 }), {
			width: "1px",
			left: "119px",
		})
	})

	it("keeps its left where it is when only its right is kept", () => {
		const anchored = at({ position: "absolute", right: "8px" })
		assert.deepStrictEqual(styles(anchored, began(), { ...pull, edge: "right", dx: 30 }), {
			width: "130px",
			left: "20px",
		})
	})

	it("keeps the proportions with shift, and the middle with alt", () => {
		assert.deepStrictEqual(
			styles(placed, began(), { ...pull, edge: "bottom-right", dx: 100, dy: 4, keep: true }),
			{ width: "200px", height: "100px" },
		)
		assert.deepStrictEqual(
			styles(placed, began(), { ...pull, edge: "right", dx: 10, centre: true }),
			{ width: "120px", left: "10px" },
		)
		assert.deepStrictEqual(
			styles(placed, began(), { ...pull, edge: "bottom", dy: 50, keep: true, centre: true }),
			{ width: "300px", height: "150px", left: "-80px", top: "-40px" },
		)
	})

	it("pulls a turned layer along its own sides, the far side staying on the canvas", () => {
		// a quarter turn: its right side points down, so pulling down widens it
		const turned = began({ turn: 90, lies: 90 })
		const got = styles(placed, turned, { ...pull, edge: "right", dy: 20 })
		// its middle goes down by half of what it grew, and not across
		assert.deepStrictEqual(got, { width: "120px", left: "10px", top: "20px" })
	})

	it("scales several together about the far side of the box around them", () => {
		const other = began({ layer: "other", place: { x: 220, y: 10 }, middle: { x: 270, y: 35 } })
		const sized = resized([placed, at({ left: "220px", top: "10px" }, "other")], [began(), other], {
			...pull,
			edge: "right",
			dx: 300,
		})
		assert.deepStrictEqual(
			sized.map((each) => each.styles),
			[{ width: "200px" }, { width: "200px", left: "420px" }],
		)
	})

	it("grows by the keys from the size it has, or the size it is drawn at", () => {
		const drawn = [{ layer: "card", width: 81.6, height: 40 }]
		assert.deepStrictEqual(resizedBy([card], drawn, "width", 10)[0]?.styles, { width: "110px" })
		assert.deepStrictEqual(resizedBy([card], drawn, "height", -1)[0]?.styles, { height: "39px" })
		assert.deepStrictEqual(resizedBy([{ ...card, locked: true }], drawn, "width", 1), [])
	})

	it("says the size in the design's pixels, whatever the zoom or the turn", () => {
		const box = { x: 10, y: 20, width: 200, height: 100 }
		assert.deepStrictEqual(sizeSaid([box], { width: 240, height: 40 }, 2), {
			x: 110,
			y: 120,
			words: "120 × 20",
		})
		assert.strictEqual(sizeSaid([box, { ...box, x: 310 }], null, 1).words, "500 × 100")
	})
})
