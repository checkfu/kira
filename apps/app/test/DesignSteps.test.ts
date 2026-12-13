import { assert, describe, it } from "vitest"
import {
	afterStep,
	cleared,
	NO_STEPS,
	redoStep,
	STEPS_KEPT,
	undoStep,
} from "../src/design/Steps.ts"
import { workspaceUndoOn } from "../src/UndoKey.ts"

describe("a design's undo and redo lines", () => {
	it("undoes the latest change until a redo is taken back by its line", () => {
		assert.deepStrictEqual(undoStep(NO_STEPS), { _tag: "Latest" })
		assert.deepStrictEqual(redoStep(NO_STEPS), { _tag: "None" })
		const undone = afterStep(NO_STEPS, { by: "undo", from: null, done: true, line: 7 })
		assert.deepStrictEqual(undone, { busy: false, redo: [7], again: [] })
		assert.deepStrictEqual(redoStep(undone), { _tag: "Line", seq: 7 })
		const redone = afterStep(undone, { by: "redo", from: 7, done: true, line: 9 })
		assert.deepStrictEqual(redone, { busy: false, redo: [], again: [9] })
		assert.deepStrictEqual(undoStep(redone), { _tag: "Line", seq: 9 })
		const back = afterStep(redone, { by: "undo", from: 9, done: true, line: 11 })
		assert.deepStrictEqual(back, { busy: false, redo: [11], again: [] })
	})

	it("pushes only lines the board named, once, and keeps the newest few", () => {
		// a board from before names no line: nothing to redo
		const old = afterStep(NO_STEPS, { by: "undo", from: null, done: true })
		assert.deepStrictEqual(redoStep(old), { _tag: "None" })
		// a refused one names none either, and the line it went by leaves its list
		const kept = { busy: true, redo: [7], again: [] }
		assert.deepStrictEqual(afterStep(kept, { by: "redo", from: 7, done: false, line: 9 }), {
			busy: false,
			redo: [],
			again: [],
		})
		// a retried answer adds nothing
		const twice = afterStep(afterStep(NO_STEPS, { by: "undo", from: null, done: true, line: 7 }), {
			by: "undo",
			from: null,
			done: true,
			line: 7,
		})
		assert.deepStrictEqual(twice.redo, [7])
		let many = NO_STEPS
		for (let line = 1; line <= STEPS_KEPT + 5; line++) {
			many = afterStep(many, { by: "undo", from: null, done: true, line })
		}
		assert.lengthOf(many.redo, STEPS_KEPT)
		assert.strictEqual(many.redo[0], 6)
	})

	it("leaves nothing to redo after a change of the page's own", () => {
		assert.deepStrictEqual(cleared({ busy: true, redo: [1, 2], again: [3] }), {
			busy: true,
			redo: [],
			again: [],
		})
	})

	it("leaves the keys to a design's page and a whiteboard, and to the workspace elsewhere", () => {
		for (const [route, on] of [
			["Design", false],
			["Whiteboard", false],
			["Issue", true],
			["Doc", true],
			["Project", true],
		] as const) {
			assert.strictEqual(workspaceUndoOn(route), on, route)
		}
	})
})
