import { assert, describe, it } from "vitest"
import {
	chosen,
	fitted,
	forCanvas,
	kept,
	Picture,
	refused,
	unplaced,
	waitsOn,
} from "../src/whiteboard/Picture.ts"
import {
	canUndo,
	commit,
	emptyHistory,
	redo,
	undo,
} from "../src/ui/uicontext/components/canvas/History.ts"
import type { Edit } from "../src/ui/uicontext/components/canvas/History.ts"
import { create } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// The picture the image tool is about to place: each move from each state.

const keeping = Picture.Keeping({ src: "blob:a", w: 320, h: 240 })
const stored = Picture.Kept({ src: "/api/files/f1", w: 320, h: 240 })

describe("the picture a whiteboard's image tool places", () => {
	it("is ready to place once chosen, at a size that fits", () => {
		assert.deepStrictEqual(chosen("blob:a", { w: 320, h: 240 }), keeping)
		assert.deepStrictEqual(fitted({ w: 1280, h: 480 }), { w: 640, h: 240 })
		assert.deepStrictEqual(fitted({ w: 100, h: 2400 }), { w: 20, h: 480 })
	})

	it("takes its address once kept, and only for the one it is", () => {
		assert.deepStrictEqual(kept(keeping, "blob:a", "/api/files/f1"), stored)
		assert.deepStrictEqual(kept(keeping, "blob:other", "/api/files/f2"), keeping)
		assert.deepStrictEqual(kept(Picture.None(), "blob:a", "/api/files/f1"), Picture.None())
		assert.deepStrictEqual(kept(stored, "blob:a", "/api/files/f9"), stored)
	})

	it("is dropped when it could not be kept, and only the one it is", () => {
		assert.deepStrictEqual(refused(keeping, "blob:a"), Picture.None())
		assert.deepStrictEqual(refused(keeping, "blob:other"), keeping)
		assert.deepStrictEqual(refused(stored, "blob:a"), stored)
		assert.deepStrictEqual(refused(Picture.None(), "blob:a"), Picture.None())
	})

	it("says whether it waits on a picture being kept", () => {
		assert.strictEqual(waitsOn(keeping, "blob:a"), true)
		assert.strictEqual(waitsOn(keeping, "blob:other"), false)
		assert.strictEqual(waitsOn(stored, "/api/files/f1"), false)
		assert.strictEqual(waitsOn(Picture.None(), "blob:a"), false)
	})

	it("gives the canvas what to place, marked while it is being kept", () => {
		assert.strictEqual(forCanvas(Picture.None()), null)
		assert.deepStrictEqual(forCanvas(keeping), { src: "blob:a", w: 320, h: 240, uploading: true })
		assert.deepStrictEqual(forCanvas(stored), { src: "/api/files/f1", w: 320, h: 240 })
	})
})

// A picture placed while it was still being kept, and then refused: it never reached the board,
// so no step back or on may draw it again. It could not be saved from there, and nobody else
// would ever see it.
describe("a picture that could not be kept, in the steps of undo", () => {
	const box = (id: string): Shape => ({
		id,
		kind: "rect",
		name: id,
		parent: null,
		x: 0,
		y: 0,
		w: 120,
		h: 80,
	})
	const lost: Shape = { ...box("pic"), kind: "image", src: "blob:a", uploading: true }
	const start: Edit = { shapes: [], selection: [], history: emptyHistory }
	const ids = (state: Edit) => state.shapes.map((shape) => shape.id)

	it("is not brought back by undoing what was drawn after it", () => {
		const placed = commit(start, [create([lost])])
		const drawn = commit(placed, [create([box("b")])])
		const after = unplaced(drawn, "blob:a")
		assert.deepStrictEqual(ids(after), ["b"])
		const back = undo(after)
		assert.deepStrictEqual(ids(back), [])
		// and nothing further back: the step that only placed it is gone with it
		assert.strictEqual(canUndo(back.history), false)
		assert.deepStrictEqual(ids(redo(back)), ["b"])
	})

	it("leaves no step that changes nothing when it was the last thing done", () => {
		const placed = commit(commit(start, [create([box("a")])]), [create([lost])])
		const after = unplaced({ ...placed, selection: ["pic"] }, "blob:a")
		assert.deepStrictEqual(ids(after), ["a"])
		assert.deepStrictEqual(after.selection, [])
		// one step back takes the box, as it would had the picture never been placed
		assert.deepStrictEqual(ids(undo(after)), [])
	})

	it("is gone from the steps ahead too, and other pictures stay", () => {
		const other: Shape = { ...lost, id: "other", src: "blob:b" }
		const placed = commit(commit(start, [create([other])]), [create([lost])])
		const back = undo(placed)
		const after = unplaced(back, "blob:a")
		assert.deepStrictEqual(ids(after), ["other"])
		assert.strictEqual(after.history.future.length, 0)
		assert.deepStrictEqual(ids(undo(after)), [])
	})
})
