import { assert, describe, it } from "vitest"
import {
	carriedOver,
	commit,
	emptyHistory,
	redo,
	undo,
} from "../src/ui/uicontext/components/canvas/History.ts"
import type { Edit } from "../src/ui/uicontext/components/canvas/History.ts"
import { create, patch } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { alike } from "../src/whiteboard/Sync.ts"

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
