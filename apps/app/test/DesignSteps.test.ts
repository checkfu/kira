import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { stepToast } from "../src/design/DesignPageParts.ts"
import { afterStep, cleared, NO_STEPS, redoLine, STEPS_KEPT } from "../src/design/Steps.ts"
import { workspaceUndoOn } from "../src/UndoKey.ts"

describe("a design's undo and redo lines", () => {
	it("redoes the newest undo, once", () => {
		assert.isUndefined(redoLine(NO_STEPS))
		const first = afterStep(NO_STEPS, { by: "undo", from: null, done: true, line: 7 })
		const undone = afterStep(first, { by: "undo", from: null, done: true, line: 8 })
		assert.strictEqual(redoLine(undone), 8)
		const redone = afterStep(undone, { by: "redo", from: 8, done: true, line: 9 })
		assert.deepStrictEqual(redone, { busy: false, waiting: [], redo: [7] })
		// ⌘Z after a redo asks the board for the latest change, which stands again
		const back = afterStep(redone, { by: "undo", from: null, done: true, line: 11 })
		assert.deepStrictEqual(back, { busy: false, waiting: [], redo: [7, 11] })
	})

	it("keeps only lines the board named, once, and the newest few", () => {
		// a board from before names no line: nothing to redo
		assert.isUndefined(redoLine(afterStep(NO_STEPS, { by: "undo", from: null, done: true })))
		// the line a refused redo went by is gone: it would only be refused again
		assert.deepStrictEqual(
			afterStep(
				{ busy: true, waiting: [], redo: [7] },
				{ by: "redo", from: 7, done: false, line: 9 },
			),
			{ busy: false, waiting: [], redo: [] },
		)
		// a refused undo names nothing to redo
		assert.deepStrictEqual(
			afterStep(
				{ busy: true, waiting: [], redo: [7] },
				{ by: "undo", from: null, done: false, line: 9 },
			),
			{ busy: false, waiting: [], redo: [7] },
		)
		// a retried answer adds nothing
		const answer = { by: "undo", from: null, done: true, line: 7 } as const
		assert.deepStrictEqual(afterStep(afterStep(NO_STEPS, answer), answer).redo, [7])
		let many = NO_STEPS
		for (let line = 1; line <= STEPS_KEPT + 5; line++) {
			many = afterStep(many, { by: "undo", from: null, done: true, line })
		}
		assert.lengthOf(many.redo, STEPS_KEPT)
		assert.strictEqual(many.redo[0], 6)
	})

	it("leaves nothing to redo after a change of the page's own", () => {
		// nor does a press that waits take that change back
		assert.deepStrictEqual(cleared({ busy: true, waiting: ["undo"], redo: [1, 2] }), {
			busy: true,
			waiting: [],
			redo: [],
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

const words = (toast: ReturnType<typeof stepToast>) =>
	Option.map(toast, (each) => `${each.title}: ${"description" in each ? each.description : ""}`)

describe("what an undo or a redo on a design says", () => {
	it("says nothing when it put back all it took on this design", () => {
		assert.isTrue(Option.isNone(stepToast("f", { by: "undo", reason: null, record: "f" })))
		assert.isTrue(Option.isNone(stepToast("f", { by: "redo", reason: null, left: 0, record: "f" })))
	})

	it("says why when it was refused", () => {
		assert.deepStrictEqual(
			words(stepToast("f", { by: "redo", reason: "Nothing was taken back." })),
			Option.some("Couldn't redo: Nothing was taken back."),
		)
	})

	it("says what it left as others made it, in parts", () => {
		assert.deepStrictEqual(
			words(stepToast("f", { by: "undo", reason: null, left: 2, record: "f" })),
			Option.some("Undone: 2 parts were changed since, and were left as they are."),
		)
	})

	it("says so when ⌘Z reached a change outside this design", () => {
		assert.deepStrictEqual(
			words(stepToast("f", { by: "undo", reason: null, record: "d" })),
			Option.some("Undone: It was a change outside this design."),
		)
	})
})
