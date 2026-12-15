import { assert, describe, it } from "vitest"
import { apply, applyAll, empty, loadsNothing } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { undoneOver, undoOps } from "../src/CanvasUndo.ts"
import { FIRST_SHADER, shaderText } from "../src/Shader.ts"

const run = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((held, op) => apply(held, op).canvas, canvas)

const start = applyAll(empty, [
	{ id: "page", _tag: "AddPage", page: "p", name: "Page", place: "k" },
]).canvas

describe("an edit of a canvas undone over later edits", () => {
	// a shader's settings are its layer's content: undone as any layer's words are
	it("puts back a shader's settings, and takes a new shader away", () => {
		const was = run(start, [
			{ id: "s1", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "k" },
			{
				id: "s2",
				_tag: "AddLayer",
				layer: "glow",
				kind: "shader",
				home: { parent: "card" },
				place: "k",
				content: shaderText(FIRST_SHADER),
			},
		])
		const faster = shaderText({ ...FIRST_SHADER, speed: 2, effect: "waves" })
		const now = run(was, [
			{ id: "s3", _tag: "SetLayer", layer: "glow", slot: "content", value: faster },
		])
		assert.strictEqual(now.layers.get("glow")?.content, faster)
		const done = undoneOver(was, now, now, "u:", loadsNothing)
		assert.strictEqual(done.canvas.layers.get("glow")?.content, shaderText(FIRST_SHADER))
		// the shader's own adding is taken back too
		const before = run(start, [
			{ id: "s4", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "k" },
		])
		const added = run(before, [
			{
				id: "s5",
				_tag: "AddLayer",
				layer: "glow",
				kind: "shader",
				home: { parent: "card" },
				place: "k",
				content: shaderText(FIRST_SHADER),
			},
		])
		const gone = undoneOver(before, added, added, "u:", loadsNothing)
		assert.isTrue(gone.canvas.layers.get("glow")?.deleted ?? true)
	})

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
