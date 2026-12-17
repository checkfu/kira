import { assert, describe, it } from "vitest"
import { apply, applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { layerHtml } from "../src/CanvasHtml.ts"
import { drawnCanvas, drawnOf, ownerOf, withWords, wordsOf } from "../src/Instances.ts"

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

	it("refuses an instance made a component, a component made an instance, and a taken one", () => {
		// an instance cannot be a component, whatever frame it is
		assert.strictEqual(
			outcome(instanced, {
				id: "a",
				_tag: "SetLayer",
				layer: "use",
				slot: "component",
				value: "1",
			}),
			"ComponentInInstance",
		)
		// nor a component an instance of another, nor of itself
		assert.strictEqual(outcome(made, set("button", "screen")), "ComponentInInstance")
		assert.strictEqual(outcome(made, set("button", "button")), "ComponentInInstance")
		// a component with a live instance is not unmade while the instance draws it
		assert.strictEqual(
			outcome(instanced, {
				id: "b",
				_tag: "SetLayer",
				layer: "button",
				slot: "component",
				value: "",
			}),
			"HasInstances",
		)
		// with the instance detached first, it is unmade as before
		assert.deepStrictEqual(
			applyAll(instanced, [
				set("use", ""),
				{ id: "c", _tag: "SetLayer", layer: "button", slot: "component", value: "" },
			]).outcomes,
			["applied", "applied"],
		)
	})

	it("draws the instances of a component that is no longer one as empty frames", () => {
		// the flag and the master are both there, as a file changed before this was refused holds
		const component = instanced.layers.get("button")
		const taken: Canvas =
			component === undefined
				? instanced
				: {
						...instanced,
						layers: new Map(instanced.layers).set("button", { ...component, component: false }),
					}
		const drawn = drawnCanvas(taken).layers
		assert.strictEqual(drawn.get("use")?.master, "button")
		// drawn plain: the component's label is not in it
		assert.isUndefined(drawn.get("use~label"))
		// and a new instance of it is refused, as of any layer that is not a component
		assert.strictEqual(outcome(taken, set("screen", "button")), "NotAComponent")
	})
})

describe("an instance inside a component", () => {
	// icon (opacity 0.5) made a component; card holds an instance of it; use is an instance of card
	const nested = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{
			id: "2",
			_tag: "AddLayer",
			layer: "icon",
			kind: "frame",
			home: { page: "p" },
			place: "1",
			styles: { opacity: "0.5" },
		},
		{ id: "3", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "5" },
		{ id: "4", _tag: "AddLayer", layer: "ic", kind: "frame", home: { parent: "card" }, place: "5" },
		{
			id: "5",
			_tag: "AddLayer",
			layer: "use",
			kind: "frame",
			home: { page: "p" },
			place: "7",
		},
		{ id: "6", _tag: "SetLayer", layer: "icon", slot: "component", value: "1" },
		{ id: "7", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{ id: "8", _tag: "SetLayer", layer: "ic", slot: "master", value: "icon" },
		{ id: "9", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("draws the nested instance with its component's styles under its own", () => {
		const drawn = drawnCanvas(nested).layers
		// the nested instance ic, drawn inside use, is drawn as icon: opacity comes with it
		assert.strictEqual(drawn.get("use~ic")?.styles.get("opacity"), "0.5")
	})
})

describe("a part shown where its component hides it", () => {
	// a button whose caption the component hides; an instance shows it again
	const shown = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{
			id: "2",
			_tag: "AddLayer",
			layer: "button",
			kind: "frame",
			home: { page: "p" },
			place: "1",
		},
		{
			id: "3",
			_tag: "AddLayer",
			layer: "caption",
			kind: "text",
			home: { parent: "button" },
			place: "5",
			content: "Send",
		},
		{ id: "4", _tag: "SetLayer", layer: "caption", slot: "hidden", value: "1" },
		{ id: "5", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "5" },
		{ id: "6", _tag: "SetLayer", layer: "button", slot: "component", value: "1" },
		{ id: "7", _tag: "SetLayer", layer: "use", slot: "master", value: "button" },
		{
			id: "8",
			_tag: "SetPartLayer",
			layer: "use",
			part: "caption",
			slot: "hidden",
			value: "",
		},
	]).canvas

	it("draws it shown, and hides it again when the change is taken back", () => {
		const drawn = drawnCanvas(shown).layers
		assert.strictEqual(drawn.get("use~caption")?.hidden, false)
		const back = applyAll(shown, [
			{
				id: "a",
				_tag: "SetPartLayer",
				layer: "use",
				part: "caption",
				slot: "hidden",
				value: null,
			},
		]).canvas
		assert.strictEqual(drawnCanvas(back).layers.get("use~caption")?.hidden, true)
	})
})

describe("an opening in a component", () => {
	// a card whose body is a slot; an instance of the card holds its own body
	const slotted = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{
			id: "2",
			_tag: "AddLayer",
			layer: "card",
			kind: "frame",
			home: { page: "p" },
			place: "1",
		},
		{
			id: "3",
			_tag: "AddLayer",
			layer: "body",
			kind: "frame",
			home: { parent: "card" },
			place: "5",
		},
		{
			id: "4",
			_tag: "AddLayer",
			layer: "hint",
			kind: "text",
			home: { parent: "body" },
			place: "5",
			content: "Default",
		},
		{ id: "5", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{ id: "6", _tag: "SetLayer", layer: "body", slot: "opening", value: "1" },
		{ id: "7", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "8", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("is made on a frame inside a component, and refused anywhere else", () => {
		assert.strictEqual(
			outcome(slotted, { id: "a", _tag: "SetLayer", layer: "body", slot: "opening", value: "" }),
			"applied",
		)
		// the component's own root is not a slot, and neither is a text
		assert.strictEqual(
			outcome(slotted, { id: "b", _tag: "SetLayer", layer: "card", slot: "opening", value: "1" }),
			"NotAnOpening",
		)
		assert.strictEqual(
			outcome(slotted, { id: "c", _tag: "SetLayer", layer: "hint", slot: "opening", value: "1" }),
			"NotAFrame",
		)
	})

	it("draws the component's own body while the slot is empty, the instance's once filled", () => {
		const empty = drawnCanvas(slotted).layers
		// the default content composes under the opening's drawn id
		assert.strictEqual(empty.get("use~body~hint")?.content, "Default")
		const filled = applyAll(slotted, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "mine",
				kind: "text",
				home: { parent: "use~body" },
				place: "5",
				content: "Mine",
			},
		]).canvas
		const drawn = drawnCanvas(filled).layers
		// the instance's own layer keeps its kept id, drawn in the slot
		assert.strictEqual(drawn.get("mine")?.content, "Mine")
		assert.strictEqual(drawn.get("mine")?.parent, "use~body")
		assert.isUndefined(drawn.get("use~body~hint"))
		// the drawn body says it is a slot either way
		assert.strictEqual(drawn.get("use~body")?.opening, true)
	})

	it("draws a frame dropped in the slot once, with what is in it once", () => {
		const filled = applyAll(slotted, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "box",
				kind: "frame",
				home: { parent: "use~body" },
				place: "5",
			},
			{
				id: "b",
				_tag: "AddLayer",
				layer: "words",
				kind: "text",
				home: { parent: "box" },
				place: "5",
				content: "Mine",
			},
		]).canvas
		const drawn = [...drawnCanvas(filled).layers.values()]
		// each layer the instance holds in its slot is drawn once, under its own name or the slot's path
		for (const kept of ["box", "words"]) {
			const times = drawn.filter((each) => each.id.split("~").at(-1) === kept)
			assert.strictEqual(
				times.length,
				1,
				`${kept} is drawn as ${times.map((each) => each.id).join(", ")}`,
			)
		}
		assert.strictEqual(drawn.find((each) => each.id.split("~").at(-1) === "words")?.parent, "box")
	})

	it("refuses layers in a drawn id that is not an opening", () => {
		assert.strictEqual(
			outcome(slotted, {
				id: "a",
				_tag: "AddLayer",
				layer: "x",
				kind: "text",
				home: { parent: "use~hint" },
				place: "5",
			}),
			"NotAnOpening",
		)
		assert.strictEqual(
			outcome(slotted, {
				id: "b",
				_tag: "AddLayer",
				layer: "x",
				kind: "text",
				home: { parent: "gone~body" },
				place: "5",
			}),
			"NotAnOpening",
		)
	})

	it("an instance in a slot draws with its own values over its component's look", () => {
		// a button with a text prop, dropped in the card's slot: it draws as an instance on a page does
		const button = applyAll(slotted, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "btn",
				kind: "frame",
				home: { page: "p" },
				place: "3",
				styles: { "background-color": "blue" },
			},
			{
				id: "b",
				_tag: "AddLayer",
				layer: "btn-label",
				kind: "text",
				home: { parent: "btn" },
				place: "5",
				content: "Buy",
				styles: { color: "black" },
			},
			{ id: "c", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
			{
				id: "d",
				_tag: "SetLayer",
				layer: "btn",
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "t", name: "T", layer: "btn-label" }]),
			},
			{
				id: "e",
				_tag: "AddLayer",
				layer: "again",
				kind: "frame",
				home: { parent: "use~body" },
				place: "3",
			},
			{ id: "f", _tag: "SetLayer", layer: "again", slot: "master", value: "btn" },
			{ id: "g", _tag: "SetGiven", layer: "again", part: "", prop: "t", value: "Hi" },
		])
		assert.deepStrictEqual(button.outcomes, [
			"applied",
			"applied",
			"applied",
			"applied",
			"applied",
			"applied",
			"applied",
		])
		const drawn = drawnCanvas(button.canvas).layers
		assert.strictEqual(drawn.get("again~btn-label")?.content, "Hi")
		assert.strictEqual(drawn.get("again")?.styles.get("background-color"), "blue")
	})

	it("refuses an instance of the card put inside the card's own content: it would draw itself", () => {
		const cycle = applyAll(slotted, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "again",
				kind: "frame",
				home: { parent: "body" },
				place: "3",
			},
			{ id: "b", _tag: "SetLayer", layer: "again", slot: "master", value: "card" },
		])
		assert.deepStrictEqual(cycle.outcomes, ["applied", "InsideItself"])
		// what was refused leaves the frame plain
		assert.strictEqual(cycle.canvas.layers.get("again")?.master, null)
	})
})

describe("a draw of one layer", () => {
	it("makes what stands under it, with what holds it, and nothing else", () => {
		assert.deepStrictEqual([...drawnOf(instanced, "use").layers.keys()].toSorted(), [
			"screen",
			"use",
			"use~label",
		])
		// what it draws there is what the whole canvas draws there
		assert.strictEqual(drawnOf(instanced, "use").layers.get("use~label")?.content, "Send")
		// asked by a drawn id, what stands under it comes, and the instance it is drawn in
		assert.deepStrictEqual([...drawnOf(instanced, "use~label").layers.keys()].toSorted(), [
			"screen",
			"use",
			"use~label",
		])
		// a kept layer brings its own frames, and never the whole canvas
		assert.deepStrictEqual([...drawnOf(instanced, "label").layers.keys()].toSorted(), [
			"button",
			"label",
		])
	})

	it("brings a slot's content with the instance it is held in, and several layers in one draw", () => {
		const card = applyAll(empty, [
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
			{
				id: "4",
				_tag: "AddLayer",
				layer: "hint",
				kind: "text",
				home: { parent: "body" },
				place: "5",
				content: "Default",
			},
			{ id: "5", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{ id: "6", _tag: "SetLayer", layer: "body", slot: "opening", value: "1" },
			{ id: "7", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
			{ id: "8", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
			{
				id: "9",
				_tag: "AddLayer",
				layer: "mine",
				kind: "text",
				home: { parent: "use~body" },
				place: "5",
				content: "Mine",
			},
		]).canvas
		// a slot's content is drawn with the instance that holds it, never on its own
		assert.deepStrictEqual([...drawnOf(card, "mine").layers.keys()].toSorted(), [
			"mine",
			"use",
			"use~body",
		])
		assert.deepStrictEqual([...drawnOf(card, ["use", "card"]).layers.keys()].toSorted(), [
			"body",
			"card",
			"hint",
			"mine",
			"use",
			"use~body",
		])
	})
})
