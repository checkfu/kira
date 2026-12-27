import { assert, describe, it } from "vitest"
import { gesturedBy } from "../src/design/Layers.ts"
import { resized, resizedBy, sizeSaid } from "../src/design/Resize.ts"
import type { Began } from "../src/design/Resize.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { encloses, marqueeBox, sweepBounds, sweepHome } from "../src/design/Sweep.ts"
import { sweptWith } from "../src/design/Walk.ts"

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
	opening: false,
	master: null,
	around: false,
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

const styles = (layer: Layer, from: Began, more: Parameters<typeof resized>[2]) =>
	resized([layer], [from], more)[0]?.styles

describe("a layer pulled by a handle", () => {
	const pull = { dx: 0, dy: 0, keep: false, centre: false }
	const placed = at({ position: "absolute", left: "20px", top: "10px" })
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

	it("gives a frame never moved both its left and its top once its resize moves it", () => {
		const fresh = at({ width: "100px" })
		assert.deepStrictEqual(styles(fresh, began(), { ...pull, edge: "left", dx: -30 }), {
			width: "130px",
			left: "-10px",
			top: "10px",
		})
		assert.deepStrictEqual(styles(fresh, began(), { ...pull, edge: "right", dx: 30 }), {
			width: "130px",
		})
	})

	it("keeps to the edges it is placed by, whichever side is pulled", () => {
		const end = at({ position: "absolute", right: "8px", width: "100px" })
		assert.deepStrictEqual(styles(end, began(), { ...pull, edge: "right", dx: 30 }), {
			width: "130px",
			right: "-22px",
		})
		assert.deepStrictEqual(styles(end, began(), { ...pull, edge: "left", dx: 30 }), {
			width: "70px",
		})
		// reaching both edges, it has no width to write
		const inset = at({ position: "absolute", left: "20px", right: "8px" })
		assert.deepStrictEqual(styles(inset, began(), { ...pull, edge: "right", dx: -10 }), {
			right: "18px",
		})
		const middle = at({
			position: "absolute",
			left: "50%",
			translate: "-50%",
			width: "100px",
		})
		assert.deepStrictEqual(styles(middle, began(), { ...pull, edge: "right", dx: 10 }), {
			width: "110px",
			left: "calc(50% + 5px)",
		})
	})

	it("leaves what is placed in a frame where it is while the frame is sized with ⌘", () => {
		const held = { ...at({ position: "absolute", left: "4px" }, "held"), parent: "card" }
		const badge = { ...at({ position: "absolute", right: "6px" }, "badge"), parent: "card" }
		const flows = { ...at({}, "flows"), parent: "card" }
		const sized = (edge: "left" | "right", still: boolean) =>
			resized([placed, held, badge, flows], [began()], { ...pull, edge, dx: 30, still })
				.slice(1)
				.map((each) => [each.layer, each.styles])
		assert.deepStrictEqual(sized("right", false), [])
		assert.deepStrictEqual(sized("right", true), [["badge", { right: "36px" }]])
		// its left side goes 30 in, so what is kept to it is 30 nearer
		assert.deepStrictEqual(sized("left", true), [["held", { left: "-26px" }]])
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

describe("a box drawn around layers", () => {
	const frame = { layer: "card", top: true, holds: true }
	const row = { layer: "row", top: false, holds: true }
	const text = { layer: "title", top: false, holds: false }
	const plain = { always: false, adds: false, picked: [] }

	it("starts on the empty canvas for the page's frames, and on a frame's empty part for its layers", () => {
		assert.deepStrictEqual(sweepHome([], plain), { frame: null })
		assert.deepStrictEqual(sweepHome([frame], plain), { frame: "card" })
		// a layer is carried, and so is a frame in a frame
		assert.isNull(sweepHome([frame, text], plain))
		assert.isNull(sweepHome([frame, row], plain))
		// a frame already picked is carried, and one with nothing in it has nothing to sweep
		assert.isNull(sweepHome([frame], { ...plain, picked: ["card"] }))
		assert.isNull(sweepHome([{ ...frame, holds: false }], plain))
		assert.deepStrictEqual(sweepHome([frame], { ...plain, picked: ["card"], adds: true }), {
			frame: "card",
		})
	})

	it("starts anywhere with the command key, in the nearest frame there", () => {
		const always = { ...plain, always: true }
		assert.deepStrictEqual(sweepHome([frame, text], always), { frame: "card" })
		assert.deepStrictEqual(sweepHome([frame, row, text], always), { frame: "row" })
		assert.deepStrictEqual(sweepHome([{ ...frame, holds: false }], always), { frame: null })
	})

	it("keeps fractional client edges for selection, rounding only the preview on the stage", () => {
		const bounds = sweepBounds({ x: 400.25, y: 295.75 }, { clientX: 70.25, clientY: 65.25 })
		assert.deepStrictEqual(marqueeBox(bounds, { left: 40.5, top: 30.5 }), {
			x: 30,
			y: 35,
			width: 330,
			height: 231,
		})
		assert.isTrue(encloses(bounds, { left: 100, top: 80, right: 400.25, bottom: 295.75 }))
		assert.isFalse(encloses(bounds, { left: 100, top: 80, right: 400.5, bottom: 295.75 }))
	})

	it("takes only what is whole inside it", () => {
		const box = { left: 0, top: 0, right: 100, bottom: 100 }
		assert.isTrue(encloses(box, { left: 10, top: 10, right: 90, bottom: 90 }))
		assert.isTrue(encloses(box, box))
		assert.isFalse(encloses(box, { left: 10, top: 10, right: 110, bottom: 90 }))
		assert.isFalse(encloses(box, { left: -10, top: -10, right: 110, bottom: 110 }))
	})

	it("replaces what was picked, or with shift goes beside it and lets go of a frame around it", () => {
		const layers = [card, { ...card, id: "title", parent: "card" }, { ...card, id: "other" }]
		assert.deepStrictEqual(sweptWith(layers, ["other"], ["title"], false), ["title"])
		assert.deepStrictEqual(sweptWith(layers, ["other"], ["title"], true), ["other", "title"])
		assert.deepStrictEqual(sweptWith(layers, ["card", "other"], ["title"], true), [
			"other",
			"title",
		])
		assert.deepStrictEqual(sweptWith(layers, ["title"], ["title"], true), ["title"])
		assert.deepStrictEqual(sweptWith(layers, ["other"], [], true), ["other"])
	})
})
