import { assert, describe, it } from "vitest"
import { apply, applyAll, empty, loadsNothing } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { undoneOver, undoOps } from "../src/CanvasUndo.ts"

const run = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((held, op) => apply(held, op).canvas, canvas)

const start = applyAll(empty, [
	{ id: "page", _tag: "AddPage", page: "p", name: "Page", place: "k" },
]).canvas

describe("an edit of a canvas undone over later edits", () => {
	it("puts back a text's style and its type, and says nothing was left", () => {
		const type = (size: string) => ({
			fontFamily: "serif",
			fontSize: size,
			fontWeight: "400",
			lineHeight: "20px",
			letterSpacing: "0px",
		})
		const use = (id: string, value: string): Op => ({
			id,
			_tag: "SetLayer",
			layer: "words",
			slot: "textStyle",
			value,
		})
		const plain = run(start, [
			{ id: "m1", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "k" },
			{
				id: "m2",
				_tag: "AddLayer",
				layer: "words",
				kind: "text",
				home: { parent: "card" },
				place: "k",
			},
			{ id: "m3", _tag: "SetTextStyle", style: "head", value: type("20px") },
			{ id: "m4", _tag: "SetTextStyle", style: "body", value: type("10px") },
		])
		const head = run(plain, [use("m5", "head")])
		const edits: ReadonlyArray<readonly [Canvas, ReadonlyArray<Op>]> = [
			[plain, [use("e1", "head")]],
			[head, [use("e2", "body")]],
			[head, [use("e3", "")]],
			[head, [{ id: "e4", _tag: "SetTextStyle", style: "head", value: null }]],
			[
				head,
				[{ id: "e5", _tag: "SetTextStyle", style: "new", value: type("9px") }, use("e6", "new")],
			],
		]
		for (const [was, edit] of edits) {
			const now = run(was, edit)
			const done = undoneOver(was, now, now, "u:", loadsNothing)
			assert.deepStrictEqual(done.canvas.layers.get("words"), was.layers.get("words"))
			assert.strictEqual(done.leftAlone, 0, edit[0]?.id)
		}
	})

	it("is nothing for an edit that moved nothing", () => {
		assert.deepStrictEqual(undoOps(start, start, "u"), [])
	})
})

describe("an undo over a layer someone took away since", () => {
	const made = run(start, [
		{ id: "m1", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "k" },
		{
			id: "m2",
			_tag: "AddLayer",
			layer: "words",
			kind: "text",
			home: { parent: "card" },
			place: "k",
		},
	])

	it("puts nothing back on it, and says it left it, so a redo there is refused, not done unseen", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
		])
		// the person's step taken back, then the text taken away by someone else
		const current = run(now, [
			{ id: "o1", _tag: "SetLayer", layer: "words", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, current, "u:", loadsNothing)
		assert.strictEqual(done.putBack, 0)
		assert.strictEqual(done.leftAlone, 1)
		assert.strictEqual(done.canvas, current)
	})

	it("counts a layer whose frame was taken away as away too", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
		])
		const current = run(now, [
			{ id: "o1", _tag: "SetLayer", layer: "card", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, current, "u:", loadsNothing)
		assert.strictEqual(done.putBack, 0)
		assert.strictEqual(done.leftAlone, 1)
	})

	it("still brings back a layer its own edit took away, with what it set on it", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
			{ id: "e2", _tag: "SetLayer", layer: "words", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, now, "u:", loadsNothing)
		assert.strictEqual(done.leftAlone, 0)
		assert.isFalse(done.canvas.layers.get("words")?.deleted)
		assert.isUndefined(done.canvas.layers.get("words")?.styles.get("color"))
	})
})
