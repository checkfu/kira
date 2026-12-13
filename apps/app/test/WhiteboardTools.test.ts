import { assert, describe, it } from "vitest"
import { canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { undoTitle, withTool } from "../src/whiteboard/Tools.ts"

// What picking a tool does to a whiteboard's canvas.

const picked = {
	...canvasState([{ id: "a", kind: "rect", name: "Rectangle", x: 0, y: 0, w: 80, h: 40 }]),
	selection: ["a"],
}

describe("picking a whiteboard tool", () => {
	// A box just drawn stays selected; an arrow started on its edge sized the box instead.
	it("lets go of what was picked when the tool draws", () => {
		for (const tool of [
			"rect",
			"ellipse",
			"arrow",
			"line",
			"pen",
			"text",
			"sticky",
			"eraser",
		] as const) {
			const next = withTool(picked, tool)
			assert.strictEqual(next.tool, tool)
			assert.deepStrictEqual(next.selection, [])
		}
	})

	it("keeps what was picked with the pointer and the hand", () => {
		for (const tool of ["select", "hand"] as const) {
			const next = withTool(picked, tool)
			assert.strictEqual(next.tool, tool)
			assert.deepStrictEqual(next.selection, ["a"])
		}
	})

	it("leaves the shapes and the undo steps as they were", () => {
		const next = withTool(picked, "arrow")
		assert.strictEqual(next.shapes, picked.shapes)
		assert.strictEqual(next.history, picked.history)
	})
})

describe("the Undo button's own words", () => {
	it("say why it is dead once someone else's change let this person's steps go", () => {
		assert.strictEqual(undoTitle(false, false), "Undo")
		assert.strictEqual(undoTitle(false, true), "Undo")
		assert.include(undoTitle(true, false), "someone else changed the board")
		// a step of their own since: it is just Undo again
		assert.strictEqual(undoTitle(true, true), "Undo")
	})
})
