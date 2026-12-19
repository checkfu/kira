import { assert, describe, it } from "vitest"
import { FIRST_PAGE } from "@kira/board/Designs"
import { dropped, stays } from "../src/design/Layers.ts"
import { iconOf } from "../src/design/SidePanel.ts"
import { aimedWhere } from "../src/design/StageTypes.ts"
import { onNothing, pinched, unscrolled } from "../src/design/StageReads.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// What a layer carried on the canvas and let go over another asks.

const frame = (part: number) => aimedWhere({ frame: true, part, holds: false })
const other = (part: number) => aimedWhere({ frame: false, part, holds: false })

/** A frame as the canvas holds it, in a frame or on the first page. */
const held = (id: string, parent: string | null, place: string): Layer => ({
	id,
	kind: "frame",
	name: id,
	content: "",
	parent,
	page: parent === null ? FIRST_PAGE : null,
	place,
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	styles: {},
	textStyle: null,
	link: null,
})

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

	it("goes into no instance: what it draws is its component's, so it is carried past", () => {
		const component = held("card", null, "i")
		const instance = { ...held("use", null, "j"), master: "card" }
		const aText = { ...held("word", null, "k"), kind: "text" as const }
		const layers = [component, instance, aText]
		// over an instance's middle it is not taken in: nothing comes of the drop
		assert.isUndefined(dropped(layers, "word", "use", "inside"))
		// a text beside it is not taken in either: only a frame stands on the page with it
		assert.isUndefined(dropped(layers, "word", "use", "after"))
		const panel = { ...held("panel", null, "k") }
		const beside = [component, instance, panel]
		// a frame goes beside it on the page: a home and a place come back
		const moved = dropped(beside, "panel", "use", "after")
		assert.deepStrictEqual(moved?.home, { page: FIRST_PAGE })
		assert.isTrue((moved?.place ?? "").length > 0)
	})
	it("is where it was when let go over nothing, itself, or the empty part of its own frame", () => {
		const layers = [
			held("screen", null, "a"),
			held("first", "screen", "a"),
			held("last", "screen", "b"),
			held("other", null, "b"),
		]
		assert.strictEqual(stays(layers, "last", null, "inside"), true)
		assert.strictEqual(stays(layers, "last", "last", "inside"), true)
		assert.strictEqual(stays(layers, "last", "screen", "inside"), true)
		// not last in its frame: let go on the frame's empty part it goes to the end
		assert.strictEqual(stays(layers, "first", "screen", "inside"), false)
		// a layer placed by its offsets after it is not in the stack: it is still the last
		const placed = { ...held("pinned", "screen", "c"), styles: { position: "absolute" } }
		assert.strictEqual(stays([...layers, placed], "last", "screen", "inside"), true)
		// over a sibling, or another frame: it moves
		assert.strictEqual(stays(layers, "last", "first", "before"), false)
		assert.strictEqual(stays(layers, "last", "other", "inside"), false)
	})
})

describe("two fingers on the design's canvas", () => {
	const camera = { x: 0, y: 0, zoom: 1 }

	it("zoom about their middle: what was under it stays under it", () => {
		const after = pinched(camera, { x: 200, y: 300, scale: 2, dx: 0, dy: 0 })
		assert.strictEqual(after.zoom, 2)
		// the world point under the middle before (200, 300) is under it still
		assert.strictEqual(after.x + 200 / after.zoom, 200)
		assert.strictEqual(after.y + 300 / after.zoom, 300)
	})

	it("move the canvas as their middle moves, without zooming", () => {
		const after = pinched(camera, { x: 200, y: 300, scale: 1, dx: 30, dy: -20 })
		assert.deepStrictEqual(after, { x: -30, y: 20, zoom: 1 })
	})
})

describe("a press on the empty canvas", () => {
	it("moves the canvas under a finger, and sweeps a box under a mouse or a pen", () => {
		assert.strictEqual(onNothing("touch"), "pan")
		assert.strictEqual(onNothing("mouse"), "sweep")
		assert.strictEqual(onNothing("pen"), "sweep")
	})
})

/** As much of a frame inside another as its icon is chosen by. */
const styled = (styles: Record<string, string>, parent: string | null = "card") => ({
	kind: "frame" as const,
	styles,
	parent,
})

describe("a layer's icon in the list", () => {
	it("is a shape's for a bare frame, round when its corners are, and a frame's otherwise", () => {
		assert.strictEqual(iconOf(styled({ width: "120px" }), false), "square")
		assert.strictEqual(iconOf(styled({ "border-top-left-radius": "50%" }), false), "circle")
		// a frame that lays out, or holds something, is a frame
		assert.strictEqual(iconOf(styled({ display: "flex" }), false), "panel")
		assert.strictEqual(iconOf(styled({ width: "120px" }), true), "panel")
		assert.strictEqual(iconOf({ kind: "text", styles: {}, parent: "card" }, false), "type")
		assert.strictEqual(iconOf({ kind: "vector", styles: {}, parent: "card" }, false), "pencil")
	})

	// SEEN (KIR-1372): an empty frame on a page had a rectangle's icon until something went in it
	it("is a frame's for one straight on a page, empty or bare as it may be", () => {
		assert.strictEqual(iconOf(styled({ width: "120px" }, null), false), "panel")
		assert.strictEqual(iconOf(styled({ "border-top-left-radius": "50%" }, null), false), "panel")
		assert.strictEqual(iconOf(styled({ width: "120px" }, "frame"), false), "square")
	})
})

describe("a box the browser scrolled", () => {
	it("goes back where it was the way it hides what runs over, and stays the way it does not", () => {
		const at = { left: 428, top: 30 }
		const still = (overflowX: string, overflowY: string) => unscrolled({ overflowX, overflowY }, at)
		assert.deepStrictEqual(still("hidden", "hidden"), { left: 0, top: 0 })
		assert.deepStrictEqual(still("hidden", "auto"), { left: 0, top: 30 })
		// one that is set to scroll is a person's to scroll
		assert.deepStrictEqual(still("auto", "scroll"), at)
	})
})
