import { assert, describe, it } from "vitest"
import { apply, applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { layerHtml } from "../src/CanvasHtml.ts"
import { drawnCanvas, ownerOf, withWords, wordsOf } from "../src/Instances.ts"

// Components and their instances: what the engine lets be, and how an instance is drawn.

/** A page with a button made a component (a frame with a label), and an empty frame beside it. */
const made = applyAll(empty, [
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
	{
		id: "2",
		_tag: "AddLayer",
		layer: "button",
		kind: "frame",
		home: { page: "p" },
		place: "1",
		styles: { "background-color": "blue", "padding-top": "8px" },
	},
	{
		id: "3",
		_tag: "AddLayer",
		layer: "label",
		kind: "text",
		home: { parent: "button" },
		place: "5",
		content: "Send",
	},
	{ id: "4", _tag: "AddLayer", layer: "screen", kind: "frame", home: { page: "p" }, place: "5" },
	{
		id: "5",
		_tag: "AddLayer",
		layer: "use",
		kind: "frame",
		home: { parent: "screen" },
		place: "5",
	},
	{ id: "6", _tag: "SetLayer", layer: "button", slot: "component", value: "1" },
]).canvas

const outcome = (canvas: Canvas, op: Op) => apply(canvas, op).outcome
const instanced = apply(made, {
	id: "7",
	_tag: "SetLayer",
	layer: "use",
	slot: "master",
	value: "button",
}).canvas

/** Makes a layer an instance of a component, or a plain frame again with "". */
const set = (layer: string, value: string): Op => ({
	id: `m:${layer}:${value}`,
	_tag: "SetLayer",
	layer,
	slot: "master",
	value,
})

describe("a component's instances", () => {
	it("are frames of a component that is there, holding nothing of their own", () => {
		assert.strictEqual(outcome(made, set("use", "button")), "applied")
		assert.strictEqual(outcome(made, set("label", "button")), "NotAFrame")
		assert.strictEqual(outcome(made, set("use", "screen")), "NotAComponent")
		assert.strictEqual(outcome(made, set("use", "nothing")), "NotThere")
		// the screen holds a layer: it cannot be drawn as the button
		const screenMade = apply(made, {
			id: "c",
			_tag: "SetLayer",
			layer: "screen",
			slot: "component",
			value: "1",
		}).canvas
		assert.strictEqual(outcome(made, set("screen", "button")), "InInstance")
		// nor can a layer go inside an instance, nor the component be made of anything but a frame
		assert.strictEqual(
			outcome(instanced, {
				id: "in",
				_tag: "AddLayer",
				layer: "more",
				kind: "text",
				home: { parent: "use" },
				place: "5",
			}),
			"InInstance",
		)
		assert.strictEqual(
			outcome(made, { id: "t", _tag: "SetLayer", layer: "label", slot: "component", value: "1" }),
			"NotAFrame",
		)
		// an instance of the screen inside the screen would draw itself
		assert.strictEqual(outcome(screenMade, set("use", "screen")), "InsideItself")
	})

	it("refuses a move or a layer brought back that would make an instance draw itself", () => {
		// the instance moved into the very component it is drawn as
		assert.strictEqual(
			outcome(instanced, {
				id: "mv",
				_tag: "MoveLayer",
				layer: "use",
				home: { parent: "button" },
				place: "9",
			}),
			"InsideItself",
		)
		// a text deleted, the frame made an instance, then the text brought back into it
		const emptied = applyAll(made, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "old",
				kind: "text",
				home: { parent: "use" },
				place: "1",
			},
			{ id: "b", _tag: "SetLayer", layer: "old", slot: "deleted", value: "1" },
			{ id: "c", _tag: "SetLayer", layer: "use", slot: "master", value: "button" },
		]).canvas
		assert.strictEqual(
			outcome(emptied, { id: "d", _tag: "SetLayer", layer: "old", slot: "deleted", value: "" }),
			"InInstance",
		)
		// and no layer kept may be named the way a drawn part is
		assert.strictEqual(
			outcome(made, {
				id: "e",
				_tag: "AddLayer",
				layer: "use~label",
				kind: "frame",
				home: { page: "p" },
				place: "9",
			}),
			"BadValue",
		)
	})

	it("draws an instance as its component, under its own styles and words", () => {
		const own = applyAll(instanced, [
			{ id: "s", _tag: "SetStyle", layer: "use", prop: "background-color", value: "red" },
			{
				id: "w",
				_tag: "SetLayer",
				layer: "use",
				slot: "content",
				value: withWords("", "label", "Save"),
			},
		]).canvas
		const drawn = drawnCanvas(own)
		const use = drawn.layers.get("use")
		const label = drawn.layers.get("use~label")
		// its own color over the component's, and the component's padding
		assert.deepStrictEqual(Object.fromEntries(use?.styles ?? []), {
			"background-color": "red",
			"padding-top": "8px",
		})
		assert.strictEqual(label?.parent, "use")
		assert.strictEqual(label?.content, "Save")
		assert.strictEqual(ownerOf("use~label"), "use")
		// the component's words, once the instance has none of its own
		assert.strictEqual(wordsOf(withWords(withWords("", "label", "Save"), "label", null)).size, 0)
		// the HTML says which is the component and which an instance of it
		const html = layerHtml(own, own.layers.get("screen") ?? own.layers.values().next().value!)
		assert.include(html, 'data-instance-of="button"')
		assert.include(html, 'data-layer="use~label"')
		assert.include(html, ">Save</div>")
	})

	it("follows the component: a change to it is drawn in every instance", () => {
		const changed = applyAll(instanced, [
			{ id: "r", _tag: "SetLayer", layer: "label", slot: "content", value: "Go" },
			{ id: "c", _tag: "SetStyle", layer: "button", prop: "padding-top", value: "12px" },
		]).canvas
		const drawn = drawnCanvas(changed)
		assert.strictEqual(drawn.layers.get("use~label")?.content, "Go")
		assert.strictEqual(drawn.layers.get("use")?.styles.get("padding-top"), "12px")
		// a component deleted leaves its instances empty, not broken
		const gone = apply(changed, {
			id: "g",
			_tag: "SetLayer",
			layer: "button",
			slot: "deleted",
			value: "1",
		}).canvas
		assert.isFalse(drawnCanvas(gone).layers.has("use~label"))
	})
})
