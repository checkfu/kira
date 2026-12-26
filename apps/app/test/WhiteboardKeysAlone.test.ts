import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { worked } from "./worked.ts"

// A whiteboard worked with no pointer at all.

const box = (id: string, x: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 0,
	w: 100,
	h: 80,
	...more,
})

describe("Enter with a tool", () => {
	it("places its shape in the middle of the view, picked", () => {
		const made = worked([], "rect", [])
		made.press("Enter")
		const shape = made.first()
		assert.deepInclude(shape, { kind: "rect", x: 450, y: 350, w: 100, h: 100 })
		assert.deepStrictEqual(made.selection(), [shape.id])
	})

	it("places the next one clear of the last, as one step to undo", () => {
		const made = worked([box("a", 450, { y: 360 })], "ellipse", [])
		made.press("Enter")
		assert.deepStrictEqual(
			made.shapes().map((each) => [each.x, each.y]),
			[
				[450, 360],
				[470, 370],
			],
		)
		made.undo()
		assert.strictEqual(made.shapes().length, 1)
	})

	it("opens the words of what a tool kept picked just drew", () => {
		const made = worked([], "rect", [])
		made.press("Enter")
		made.press("Enter")
		made.type("Start")
		const words = made.shapes().find((each) => each.kind === "text")
		assert.strictEqual(words?.text, "Start")
		assert.strictEqual(made.shapes().length, 2)
	})

	it("opens a text's and a note's words", () => {
		for (const tool of ["text", "sticky"] as const) {
			const made = worked([], tool, [])
			made.press("Enter")
			assert.strictEqual(made.editing(), made.first().id)
			made.type("Hello")
			assert.strictEqual(made.first().text, "Hello")
		}
	})

	it("places nothing for someone who may only look", () => {
		const made = worked([], "rect", [], {}, { can: [] })
		made.press("Enter")
		assert.strictEqual(made.shapes().length, 0)
	})
})

describe("Enter with nothing picked", () => {
	it("picks the first shape that can be picked, and Tab goes on", () => {
		const made = worked([box("a", 0, { locked: true }), box("b", 200), box("c", 400)], "select", [])
		made.press("Enter")
		assert.deepStrictEqual(made.selection(), ["b"])
		made.press("Tab")
		assert.deepStrictEqual(made.selection(), ["c"])
	})

	it("brings what is picked into view", () => {
		const made = worked([box("a", 5000), box("b", -5000)], "select", [])
		made.press("Enter")
		const there = made.camera()
		assert.notDeepEqual(there, { x: 0, y: 0, zoom: 1 })
		made.press("Tab")
		assert.notDeepEqual(made.camera(), there)
	})
})
