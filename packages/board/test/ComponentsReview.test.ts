import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { combined } from "../src/InstanceEdits.ts"
import { drawnCanvas } from "../src/Instances.ts"

// What a review of the components found, each as the result that is right: a combine keeps each
// frame's look, a source is kept and undone, props that cannot be read are refused.

const edit = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas => applyAll(canvas, ops).canvas

describe("combining frames as variants", () => {
	const two = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{
			id: "2",
			_tag: "AddLayer",
			layer: "one",
			kind: "frame",
			home: { page: "p" },
			place: "1",
			styles: { "background-color": "black", left: "0px", top: "0px" },
		},
		{
			id: "3",
			_tag: "AddLayer",
			layer: "one-text",
			kind: "text",
			home: { parent: "one" },
			place: "5",
			content: "Buy",
			styles: { color: "white" },
		},
		{
			id: "4",
			_tag: "AddLayer",
			layer: "two",
			kind: "frame",
			home: { page: "p" },
			place: "7",
			styles: { "background-color": "white", left: "200px", top: "40px" },
		},
		{
			id: "5",
			_tag: "AddLayer",
			layer: "two-text",
			kind: "text",
			home: { parent: "two" },
			place: "5",
			content: "Try",
			styles: { color: "black" },
		},
	]).canvas

	it("draws each frame as it was drawn, and keeps where each stands", () => {
		const before = drawnCanvas(two)
		const after = drawnCanvas(edit(two, combined(two, ["one", "two"], "Variant", "v")))
		for (const [frame, text] of [
			["one", "one-text"],
			["two", "two-text"],
		] as const) {
			const was = before.layers.get(frame)
			const is = after.layers.get(frame)
			assert.strictEqual(
				is?.styles.get("background-color"),
				was?.styles.get("background-color"),
				frame,
			)
			// where it stands is its own, never the component's
			assert.strictEqual(is?.styles.get("left"), was?.styles.get("left"), `${frame} left`)
			assert.strictEqual(is?.styles.get("top"), was?.styles.get("top"), `${frame} top`)
			const wasText = before.layers.get(text)
			const isText = [...after.layers.values()].find(
				(each) => each.parent === frame && each.kind === "text",
			)
			assert.strictEqual(isText?.content, wasText?.content, `${frame} words`)
			assert.strictEqual(
				isText?.styles.get("color"),
				wasText?.styles.get("color"),
				`${frame} colour`,
			)
		}
	})
})

const card = applyAll(empty, [
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
	{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "1" },
	{
		id: "3",
		_tag: "AddLayer",
		layer: "label",
		kind: "text",
		home: { parent: "card" },
		place: "5",
		content: "Send",
	},
	{ id: "4", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
	{
		id: "5",
		_tag: "SetLayer",
		layer: "card",
		slot: "props",
		value: JSON.stringify([{ _tag: "Text", id: "title", name: "Title", layer: "label" }]),
	},
]).canvas

describe("a component's code link", () => {
	const linked = edit(card, [
		{
			id: "6",
			_tag: "SetLayer",
			layer: "card",
			slot: "source",
			value: JSON.stringify({ path: "src/Card.tsx", export: "Card" }),
		},
	])

	it("is kept when it is set", () => {
		assert.deepStrictEqual(linked.layers.get("card")?.source, {
			path: "src/Card.tsx",
			export: "Card",
		})
	})

	it("comes back when an undo of taking it away is undone, and goes on an undo of setting it", () => {
		const gone = edit(linked, [
			{ id: "7", _tag: "SetLayer", layer: "card", slot: "source", value: "" },
		])
		assert.strictEqual(gone.layers.get("card")?.source, null)
		const back = edit(gone, undoOps(linked, gone, "u:"))
		assert.deepStrictEqual(back.layers.get("card")?.source, {
			path: "src/Card.tsx",
			export: "Card",
		})
		const unset = edit(linked, undoOps(card, linked, "v:"))
		assert.strictEqual(unset.layers.get("card")?.source, null)
	})
})

describe("props that cannot be read", () => {
	it("are refused, and the props that were there stay", () => {
		const result = applyAll(card, [
			{ id: "8", _tag: "SetLayer", layer: "card", slot: "props", value: '[{"_tag":"Text","id":' },
		])
		assert.strictEqual(result.canvas.layers.get("card")?.props.length, 1)
		assert.deepStrictEqual(result.outcomes, ["BadProps"])
	})
})

describe("undoing a value set for a nested part", () => {
	it("puts it back after it was emptied", () => {
		const inner = applyAll(card, [
			{ id: "9", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
			{ id: "10", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
			{ id: "11", _tag: "SetGiven", layer: "use", part: "", prop: "title", value: "Hello" },
		]).canvas
		const emptied = edit(inner, [
			{ id: "12", _tag: "SetGiven", layer: "use", part: "", prop: "title", value: null },
		])
		const back = edit(emptied, undoOps(inner, emptied, "u:"))
		assert.strictEqual(back.layers.get("use")?.given.get("title"), "Hello")
	})
})
