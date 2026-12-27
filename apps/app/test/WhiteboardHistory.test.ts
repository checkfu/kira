import { assert, describe, it } from "vitest"
import {
	carriedOver,
	commit,
	emptyHistory,
	redo,
	undo,
} from "../src/ui/uicontext/components/canvas/History.ts"
import type { Edit } from "../src/ui/uicontext/components/canvas/History.ts"
import { create, patch, reparent } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { alike, changesBetween } from "../src/whiteboard/Sync.ts"

// Undo and redo on a board someone else changes too: what they changed is carried into every
// step, so going back or on keeps their work.

const box = (id: string, x: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 100,
	w: 120,
	h: 80,
})

const start: Edit = { shapes: [], selection: [], history: emptyHistory }

/** The board's scene arrives: the steps take what they changed, and the scene is theirs. */
const told = (state: Edit, theirs: ReadonlyArray<Shape>): Edit => ({
	...state,
	shapes: theirs,
	history: carriedOver(state.history, state.shapes, theirs, alike),
})

const where = (state: Edit) => state.shapes.map((shape) => `${shape.id}@${shape.x}`).toSorted()

describe("a change that changes nothing", () => {
	it("is no step of undo, and leaves what can be done again", () => {
		const back = undo(commit(start, [create([box("a", 100)])]))
		assert.strictEqual(commit(back, [patch([])]), back)
		// the same for nothing asked at all
		assert.strictEqual(commit(back, []), back)
	})
})

describe("undo and redo, while someone else changes the board", () => {
	it("does not put a child back in a frame the other person deleted", () => {
		const frame: Shape = { ...box("f", 0), kind: "frame" }
		const child = { ...box("a", 10), parent: frame.id }
		const lifted = commit({ ...start, shapes: [frame, child] }, [reparent(["a"], null)])
		const both = told(lifted, [box("a", 10)])
		assert.deepStrictEqual(undo(both).shapes, both.shapes)
	})

	it("does not nest two frames in each other when the other person reverses them", () => {
		const frame: Shape = { ...box("f", 0), kind: "frame" }
		const inner: Shape = { ...box("a", 10), kind: "frame", parent: frame.id }
		const lifted = commit({ ...start, shapes: [frame, inner] }, [reparent(["a"], null)])
		const both = told(lifted, [
			{ ...inner, parent: null },
			{ ...frame, parent: inner.id },
		])
		assert.deepStrictEqual(undo(both).shapes, both.shapes)
	})

	it("undoes a move without reversing another person's stacking order", () => {
		const a = box("a", 10)
		const b = box("b", 20)
		const c = box("c", 30)
		const shifted = commit({ ...start, shapes: [a, b, c] }, [
			patch([{ id: "a", patch: { x: 75 } }]),
		])
		const both = told(shifted, [box("a", 75), c, b])
		const back = undo(both)
		assert.deepStrictEqual(back.shapes, [a, c, b])
		assert.deepStrictEqual(
			changesBetween(both.shapes, back.shapes).map((change) => change._tag),
			["Patch"],
		)
		const after = redo(told(undo(shifted), [a, c, b]))
		assert.deepStrictEqual(after.shapes, [box("a", 75), c, b])
	})

	it("keeps a new sibling between its neighbors while undoing a change", () => {
		const a = box("a", 10)
		const b = box("b", 20)
		const c = box("c", 30)
		const shifted = commit({ ...start, shapes: [a, c] }, [patch([{ id: "a", patch: { x: 75 } }])])
		const back = undo(told(shifted, [box("a", 75), b, c]))
		assert.deepStrictEqual(back.shapes, [a, b, c])
	})

	it("keeps the frame around a child edited after both were pasted", () => {
		const frame: Shape = { ...box("frame", 0), kind: "frame" }
		const child = { ...box("a", 20), parent: frame.id }
		const sibling = { ...box("b", 40), parent: frame.id }
		const pasted = commit(start, [create([frame, child, sibling])])
		const edited = { ...child, x: 25 }
		const back = undo(told(pasted, [frame, edited, sibling]))
		assert.deepStrictEqual(back.shapes, [frame, edited])
		assert.deepStrictEqual(redo(back).shapes, [frame, edited, sibling])
	})

	it("can still undo a separate reorder when a new sibling arrives", () => {
		const a = box("a", 10)
		const b = box("b", 20)
		const c = box("c", 30)
		const moved = commit({ ...start, shapes: [a, b] }, [reparent(["a"], null)])
		assert.deepStrictEqual(moved.shapes, [b, a])
		assert.deepStrictEqual(undo(told(moved, [b, a, c])).shapes, [a, b, c])
	})

	it("keeps their shape through undo and redo of one's own", () => {
		const mine = commit(start, [create([box("mine", 100)])])
		const both = told(mine, [...mine.shapes, box("theirs", 400)])
		const back = undo(both)
		assert.deepStrictEqual(where(back), ["theirs@400"])
		assert.deepStrictEqual(where(redo(back)), ["mine@100", "theirs@400"])
	})

	it("takes theirs for a shape both changed: one's own change to it leaves that step", () => {
		const made = commit(start, [create([box("a", 100)])])
		const moved = commit(made, [patch([{ id: "a", patch: { x: 200 } }])])
		// they moved it too, after
		const both = told(moved, [box("a", 300)])
		const back = undo(both)
		// the undo of one's move does not take their move away
		assert.deepStrictEqual(where(back), ["a@300"])
		assert.deepStrictEqual(where(redo(back)), ["a@300"])
	})

	it("never brings back a shape they removed", () => {
		const made = commit(start, [create([box("a", 100), box("b", 400)])])
		const moved = commit(made, [patch([{ id: "a", patch: { x: 200 } }])])
		const removed = told(moved, [box("b", 400)])
		const back = undo(removed)
		assert.deepStrictEqual(where(back), ["b@400"])
		// back to before anything was made, and on again: it stays gone
		assert.deepStrictEqual(where(undo(back)), [])
		assert.deepStrictEqual(where(redo(redo(undo(back)))), ["b@400"])
	})

	it("is the same steps when the board holds what this page had, read back anew", () => {
		const made = commit(start, [create([box("a", 100)])])
		const more = commit(made, [create([box("b", 400)])])
		// the board's copy is another object, with a field left out that the page held empty
		const read = more.shapes.map((shape) => ({ ...shape, label: undefined }))
		assert.strictEqual(carriedOver(more.history, more.shapes, read, alike), more.history)
		// so undo still goes back a step
		assert.deepStrictEqual(where(undo(told(more, read))), ["a@100"])
	})
})
