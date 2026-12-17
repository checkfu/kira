import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { DesignAnswer, readDesign } from "../src/DesignReads.ts"
import { combined } from "../src/InstanceEdits.ts"
import { drawnCanvas, drawnLayers } from "../src/Instances.ts"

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

describe("what an instance draws", () => {
	const withSlot = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "1" },
		{
			id: "3",
			_tag: "AddLayer",
			layer: "body",
			kind: "frame",
			home: { parent: "card" },
			place: "5",
		},
		{ id: "4", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{ id: "5", _tag: "SetLayer", layer: "body", slot: "opening", value: "1" },
		{ id: "6", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "7", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
		{
			id: "8",
			_tag: "AddLayer",
			layer: "extra",
			kind: "text",
			home: { parent: "use~body" },
			place: "5",
			content: "Held",
		},
	]).canvas

	it("holds every layer once, a slot's content included", () => {
		// the array the exports read, not the map the screen makes of it, which would hide a repeat
		const ids = drawnLayers<ReadonlyMap<string, string>, Layer>(
			[...withSlot.layers.values()],
			(component, own) => new Map([...component, ...own]),
			(under) => under,
		).map((layer) => layer.id)
		assert.strictEqual(new Set(ids).size, ids.length, ids.join(", "))
		assert.isTrue(ids.includes("extra"))
	})
})

describe("an instance inside a component", () => {
	// a button with a choice of look and a text prop, in a card that holds one
	const nested = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{ id: "2", _tag: "AddLayer", layer: "btn", kind: "frame", home: { page: "p" }, place: "1" },
		{
			id: "3",
			_tag: "AddLayer",
			layer: "t",
			kind: "text",
			home: { parent: "btn" },
			place: "5",
			content: "Buy",
			styles: { color: "black" },
		},
		{ id: "4", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
		{
			id: "5",
			_tag: "SetLayer",
			layer: "btn",
			slot: "props",
			value: JSON.stringify([
				{
					_tag: "Choice",
					id: "v",
					name: "Look",
					default: "a",
					options: [
						{ id: "a", name: "A", parts: {} },
						{ id: "b", name: "B", parts: { t: { styles: { color: "red" } } } },
					],
				},
				{ _tag: "Text", id: "words", name: "Words", layer: "t" },
			]),
		},
		{ id: "6", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "3" },
		{
			id: "7",
			_tag: "AddLayer",
			layer: "inner",
			kind: "frame",
			home: { parent: "card" },
			place: "5",
		},
		{ id: "8", _tag: "SetLayer", layer: "inner", slot: "master", value: "btn" },
		{ id: "9", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{ id: "10", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "11", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("draws with the values its instance in the component is given from outside", () => {
		const given = applyAll(nested, [
			{ id: "12", _tag: "SetGiven", layer: "use", part: "inner", prop: "v", value: "b" },
			{ id: "13", _tag: "SetGiven", layer: "use", part: "inner", prop: "words", value: "Hello" },
		])
		assert.deepStrictEqual(given.outcomes, ["applied", "applied"])
		const drawn = drawnCanvas(given.canvas).layers.get("use~inner~t")
		assert.strictEqual(drawn?.styles.get("color"), "red")
		assert.strictEqual(drawn?.content, "Hello")
	})

	it("draws with the values the component's own instance holds", () => {
		const held = applyAll(nested, [
			{ id: "12", _tag: "SetGiven", layer: "inner", part: "", prop: "v", value: "b" },
		]).canvas
		assert.strictEqual(drawnCanvas(held).layers.get("use~inner~t")?.styles.get("color"), "red")
	})
})

describe("a swap prop", () => {
	const comp = (id: string, word: string, at: string) => [
		{ id: `${id}1`, _tag: "AddLayer", layer: id, kind: "frame", home: { page: "p" }, place: at },
		{
			id: `${id}2`,
			_tag: "AddLayer",
			layer: `${id}-t`,
			kind: "text",
			home: { parent: id },
			place: "5",
			content: word,
		},
		{ id: `${id}3`, _tag: "SetLayer", layer: id, slot: "component", value: "1" },
	]
	const swappable = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		...comp("iconA", "A", "1"),
		...comp("iconB", "B", "2"),
		{ id: "4", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "3" },
		{ id: "5", _tag: "AddLayer", layer: "ic", kind: "frame", home: { parent: "card" }, place: "5" },
		{ id: "6", _tag: "SetLayer", layer: "ic", slot: "master", value: "iconA" },
		{ id: "7", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{
			id: "8",
			_tag: "SetLayer",
			layer: "card",
			slot: "props",
			value: JSON.stringify([
				{ _tag: "Swap", id: "s", name: "Icon", layer: "ic", among: ["iconA", "iconB"] },
			]),
		},
		{ id: "9", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "10", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("set on the instance itself draws the other component, and is undone", () => {
		const done = applyAll(swappable, [
			{ id: "11", _tag: "SetGiven", layer: "use", part: "", prop: "s", value: "iconB" },
		])
		assert.deepStrictEqual(done.outcomes, ["applied"])
		assert.strictEqual(drawnCanvas(done.canvas).layers.get("use~ic~iconB-t")?.content, "B")
		const back = edit(done.canvas, undoOps(swappable, done.canvas, "u:"))
		assert.isUndefined(drawnCanvas(back).layers.get("use~ic~iconB-t"))
		assert.strictEqual(drawnCanvas(back).layers.get("use~ic~iconA-t")?.content, "A")
	})
})

describe("the overview of a design", () => {
	it("tells each component's props, slots, instances and code link through the door's schema", () => {
		const linked = edit(card, [
			{
				id: "20",
				_tag: "SetLayer",
				layer: "card",
				slot: "source",
				value: JSON.stringify({ path: "src/Card.tsx", export: "Card" }),
			},
		])
		const told = Schema.encodeSync(DesignAnswer)(readDesign(linked, { what: "overview" }, ""))
		assert.deepStrictEqual(told.what === "overview" ? told.components : [], [
			{
				id: "card",
				name: "",
				props: [{ id: "title", name: "Title", kind: "Text" }],
				slots: [],
				instances: 0,
				source: { path: "src/Card.tsx", export: "Card" },
			},
		])
	})
})
