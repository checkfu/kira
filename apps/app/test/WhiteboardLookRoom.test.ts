import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { clearOfLook, LOOK_WIDTH, lookCovers } from "../src/whiteboard/LookRoom.ts"
import { worked } from "./worked.ts"

// The look beside the board covers its left edge. What is picked is brought clear of it, by the
// least the view moves, and not when the look is somewhere else (a phone's sheet) or covers nothing.

const at = (id: string, x: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 200,
	w: 100,
	h: 80,
})

describe("a look beside the board", () => {
	it("covers its width and the gaps, and only the gap where it is not beside", () => {
		assert.strictEqual(lookCovers(true), LOOK_WIDTH + 24)
		assert.strictEqual(lookCovers(false), 12)
	})

	it("asks for the shape picked alone, once for each pick", () => {
		assert.strictEqual(clearOfLook(true, ["a"], 1), "a:1")
		assert.strictEqual(clearOfLook(true, ["a"], 2), "a:2")
		assert.isNull(clearOfLook(true, ["a", "b"], 3))
		assert.isNull(clearOfLook(true, [], 3))
		assert.isNull(clearOfLook(false, ["a"], 3))
	})

	it("moves the view so a picked shape at the left edge is clear of it", () => {
		const board = worked([at("a", 40)], "select", [], {}, { insets: { left: lookCovers(true) } })
		board.send({ _tag: "ChangedShow", show: "a:1" })
		// the shape's left edge, on the screen, is past the look
		const screenLeft = (40 - board.camera().x) * board.camera().zoom
		assert.isAtLeast(screenLeft, lookCovers(true))
		assert.strictEqual(board.camera().zoom, 1)
	})

	it("leaves the view where a shape is clear of it already", () => {
		const board = worked([at("a", 600)], "select", [], {}, { insets: { left: lookCovers(true) } })
		board.send({ _tag: "ChangedShow", show: "a:1" })
		assert.deepStrictEqual(board.camera(), { x: 0, y: 0, zoom: 1 })
	})

	// SEEN (KIR-1353): one click on a sticky from 17% jumped the board to 100% on it
	it("keeps the zoom a shape is picked at from far off", () => {
		const board = worked(
			[at("a", 40), at("b", 4000)],
			"select",
			[],
			{},
			{
				insets: { left: lookCovers(true) },
			},
		)
		for (let turn = 0; turn < 3; turn++) {
			board.send({ _tag: "ScrolledWheel", x: 0, y: 0, dx: 0, dy: 5000, zoom: true })
		}
		const far = board.camera().zoom
		assert.isBelow(far, 0.5)
		board.send({ _tag: "ChangedShow", show: "a:1" })
		assert.strictEqual(board.camera().zoom, far)
	})
})
