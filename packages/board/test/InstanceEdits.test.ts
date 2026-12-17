import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { drawnCanvas } from "../src/Instances.ts"
import {
	combined,
	detached,
	PLACEMENT,
	pushed,
	resetInstance,
	resetPart,
} from "../src/InstanceEdits.ts"
import { layerHtml } from "../src/CanvasHtml.ts"

// The edits shared by the page and the door: a detach that keeps the look, and a reset that
// keeps where a layer stands.

/** A button made a component, an instance of it that changed a part and one of its own styles. */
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
		styles: { color: "white" },
	},
	{
		id: "4",
		_tag: "AddLayer",
		layer: "use",
		kind: "frame",
		home: { page: "p" },
		place: "5",
		name: "Button",
		styles: { left: "10px", top: "20px" },
	},
	{ id: "5", _tag: "SetLayer", layer: "button", slot: "component", value: "1" },
	{ id: "6", _tag: "SetLayer", layer: "use", slot: "master", value: "button" },
	{
		id: "7",
		_tag: "SetPartStyle",
		layer: "use",
		part: "label",
		prop: "color",
		value: "red",
	},
	{
		id: "8",
		_tag: "SetPartLayer",
		layer: "use",
		part: "label",
		slot: "content",
		value: "Send it",
	},
	{ id: "9", _tag: "SetStyle", layer: "use", prop: "background-color", value: "black" },
]).canvas

const edit = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas => applyAll(canvas, ops).canvas

/** The instance's drawing as HTML, ids renamed by `as`, so a detach's look can be compared. */
const drawn = (canvas: Canvas, as: ReadonlyMap<string, string>): string => {
	const drawn = drawnCanvas(canvas)
	const layer = drawn.layers.get("use")
	if (layer === undefined) {
		return ""
	}
	const named = (one: Layer): Layer => ({
		...one,
		id: as.get(one.id) ?? one.id,
		parent: one.parent === null ? null : (as.get(one.parent) ?? one.parent),
		master:
			one.master === null || !as.has(one.master) ? one.master : (as.get(one.master) ?? one.master),
	})
	// what an instance is (its component, its changes) is not its look: ids, the component it
	// is drawn as and the changes it holds are renamed or dropped, and a style's order is not
	// its look either, so the declarations are sorted
	return layerHtml(
		{
			...drawn,
			layers: new Map(
				[...drawn.layers.values()].map((one) => [as.get(one.id) ?? one.id, named(one)]),
			),
		},
		named(layer),
	)
		.replaceAll(/ data-layer="[^"]*"/gu, "")
		.replaceAll(/ data-instance-of="[^"]*"/gu, "")
		.replaceAll(/ data-overrides="[^"]*"/gu, "")
		.replaceAll(
			/ style="([^"]*)"/gu,
			(_all, one: string) => ` style="${one.split("; ").toSorted().join("; ")}"`,
		)
}

describe("detaching an instance", () => {
	it("leaves a plain frame that looks exactly as it did", () => {
		const before = drawn(made, new Map([["use", "use"]]))
		const after = edit(made, detached(made, "use", "d"))
		const plain = after.layers.get("use")
		assert.isNotNull(plain)
		assert.strictEqual(plain?.master, null)
		// the instance's changes to its component's layers are gone: it holds them itself now
		assert.strictEqual(plain?.parts.size, 0)
		// the label it drew is a layer of its own, with the words and colour the instance gave it
		const label = [...after.layers.values()].find((each) => each.parent === "use")
		assert.strictEqual(label?.content, "Send it")
		assert.strictEqual(label?.styles.get("color"), "red")
		assert.strictEqual(label?.styles.get("background-color"), undefined)
		// drawn again as it is now, the HTML is what it drew, the id aside
		const ids = new Map<string, string>([["use", "use"]])
		let count = 0
		for (const each of after.layers.values()) {
			if (each.parent === "use") {
				ids.set(each.id, `part${count}`)
				count += 1
			}
		}
		assert.strictEqual(drawn(after, ids), before)
	})
})

describe("resetting an instance", () => {
	it("keeps where it stands, and takes what it changed of its component back", () => {
		const ops = resetInstance(made, "use", "r1-")
		const said = JSON.stringify(ops)
		// placement is not an override: left and top stay, and no op names them
		assert.isFalse(said.includes('prop":"left'))
		// its own background was its own change to the root, so it goes
		assert.isTrue(said.includes("background"))
		const after = edit(made, ops)
		const plain = after.layers.get("use")
		assert.strictEqual(plain?.styles.get("left"), "10px")
		assert.strictEqual(plain?.styles.get("background-color"), undefined)
		assert.strictEqual(plain?.parts.size, 0)
	})

	it("refuses a layer that is not an instance, and says what placement is", () => {
		assert.deepStrictEqual(resetInstance(made, "button", "r2-"), [])
		assert.isTrue(PLACEMENT.has("left"))
		assert.isTrue(PLACEMENT.has("grid-area"))
		assert.isFalse(PLACEMENT.has("width"))
	})
})

describe("pushing an instance's changes to its component", () => {
	it("writes them on the component, and takes them back off this one", () => {
		const after = edit(made, pushed(made, "use", "u"))
		// the label the component draws is red with the instance's words now
		const label = after.layers.get("label")
		assert.strictEqual(label?.styles.get("color"), "red")
		assert.strictEqual(label?.content, "Send it")
		// the component's own look is what the instance had set on itself
		const button = after.layers.get("button")
		assert.strictEqual(button?.styles.get("background-color"), "black")
		// the instance holds nothing of its own any more, but where it stands
		const use = after.layers.get("use")
		assert.strictEqual(use?.parts.size, 0)
		assert.strictEqual(use?.styles.get("left"), "10px")
		assert.strictEqual(use?.styles.get("background-color"), undefined)
		// and it looks as it did: drawn, the red and the words are there still
		const drawn = drawnCanvas(after).layers
		assert.strictEqual(drawn.get("use~label")?.styles.get("color"), "red")
		assert.strictEqual(drawn.get("use~label")?.content, "Send it")
	})

	it("lets another instance follow, and one that changes the same property keep its own", () => {
		const two = edit(made, [
			{
				_tag: "AddLayer",
				id: "a",
				layer: "two",
				kind: "frame",
				home: { page: "p" },
				place: "7",
				styles: { left: "100px", top: "0px" },
			},
			{ _tag: "SetLayer", id: "b", layer: "two", slot: "master", value: "button" },
			// the second instance changes the label's colour its own way
			{
				_tag: "SetPartStyle",
				id: "c",
				layer: "two",
				part: "label",
				prop: "color",
				value: "green",
			},
		])
		const pushedTwo = edit(two, pushed(two, "use", "u"))
		// the component is red: the second instance follows but for its own green
		assert.strictEqual(pushedTwo.layers.get("label")?.styles.get("color"), "red")
		const drawn = drawnCanvas(pushedTwo).layers
		assert.strictEqual(drawn.get("use~label")?.styles.get("color"), "red")
		assert.strictEqual(drawn.get("two~label")?.styles.get("color"), "green")
	})

	it("never pushes where it stands, and is nothing on a layer that is not an instance", () => {
		const ops = pushed(made, "use", "u")
		assert.isFalse(JSON.stringify(ops).includes('"prop":"left"'))
		assert.deepStrictEqual(pushed(made, "button", "u"), [])
		assert.deepStrictEqual(pushed(made, "nothere", "u"), [])
	})
})

describe("resetting one part", () => {
	it("takes that part's change back, and only that one", () => {
		const ops = resetPart(made, "use", "label", "p1-")
		const said = JSON.stringify(ops)
		assert.isTrue(said.includes("color"))
		assert.isFalse(said.includes("hidden"))
		const after = edit(made, ops)
		assert.strictEqual(after.layers.get("use")?.parts.size, 0)
		// the instance's own look stays: it is not a part's change
		assert.strictEqual(after.layers.get("use")?.styles.get("background-color"), "black")
	})
	it("is nothing for a part that is not changed, or a layer that is not an instance", () => {
		assert.deepStrictEqual(resetPart(made, "use", "nothere", "p2-"), [])
		assert.deepStrictEqual(resetPart(made, "button", "label", "p3-"), [])
	})
})

describe("combining frames as variants", () => {
	// two buttons differing in colour and words
	const two = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		{
			id: "2",
			_tag: "AddLayer",
			layer: "one",
			kind: "frame",
			home: { page: "p" },
			place: "1",
			styles: { "background-color": "black" },
		},
		{
			id: "3",
			_tag: "AddLayer",
			layer: "one-text",
			kind: "text",
			home: { parent: "one" },
			place: "5",
			content: "Buy",
		},
		{
			id: "4",
			_tag: "AddLayer",
			layer: "two",
			kind: "frame",
			home: { page: "p" },
			place: "7",
			styles: { "background-color": "white" },
		},
		{
			id: "5",
			_tag: "AddLayer",
			layer: "two-text",
			kind: "text",
			home: { parent: "two" },
			place: "5",
			content: "Try",
		},
	]).canvas

	it("makes the first the component, the others instances set to their looks", () => {
		const after = edit(two, combined(two, ["one", "two"], "Variant", "v"))
		const one = after.layers.get("one")
		assert.strictEqual(one?.component, true)
		const choice = one?.props.find((prop) => prop._tag === "Choice")
		assert.isDefined(choice)
		assert.strictEqual(choice?.options.length, 2)
		// the second frame is now an instance set to the white option
		const second = after.layers.get("two")
		assert.strictEqual(second?.master, "one")
		const said = second?.given.get(`choice-v`)
		assert.isDefined(said)
		// its own look is held as the option's change: black stays the default
		const drawn = after.layers.get("two")
		assert.strictEqual(drawn?.styles.get("background-color"), undefined)
	})

	it("refuses frames whose structures differ, and frames that are instances", () => {
		const odd = applyAll(two, [
			{
				id: "a",
				_tag: "AddLayer",
				layer: "extra",
				kind: "text",
				home: { parent: "two" },
				place: "7",
				content: "Extra",
			},
		]).canvas
		assert.deepStrictEqual(combined(odd, ["one", "two"], "Variant", "v"), [])
		// one is a component after the earlier combine, so it is refused as a base that is an instance...
		const after = edit(two, combined(two, ["one", "two"], "Variant", "v"))
		assert.strictEqual(after.layers.get("two")?.master, "one")
		assert.deepStrictEqual(combined(after, ["two", "one"], "Variant", "w"), [])
	})

	it("refuses what no option could carry of an instance inside the frames, and carries what it could", () => {
		const base = applyAll(empty, [
			{ id: "b1", _tag: "AddPage", page: "p", name: "Page 1", place: "9" },
			{ id: "b2", _tag: "AddLayer", layer: "btn", kind: "frame", home: { page: "p" }, place: "9" },
			{
				id: "b3",
				_tag: "AddLayer",
				layer: "btn-label",
				kind: "text",
				home: { parent: "btn" },
				place: "1",
				content: "Send",
			},
			{ id: "b4", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
			{
				id: "b5",
				_tag: "SetLayer",
				layer: "btn",
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "words", name: "Words", layer: "btn-label" }]),
			},
			{ id: "c1", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "3" },
			{
				id: "c2",
				_tag: "AddLayer",
				layer: "card-inner",
				kind: "frame",
				home: { parent: "card" },
				place: "1",
			},
			{ id: "c3", _tag: "SetLayer", layer: "card-inner", slot: "master", value: "btn" },
			{
				id: "d1",
				_tag: "AddLayer",
				layer: "card2",
				kind: "frame",
				home: { page: "p" },
				place: "4",
			},
			{
				id: "d2",
				_tag: "AddLayer",
				layer: "card2-inner",
				kind: "frame",
				home: { parent: "card2" },
				place: "1",
			},
			{ id: "d3", _tag: "SetLayer", layer: "card2-inner", slot: "master", value: "btn" },
		]).canvas
		// an instance inside a frame changing its component's text: no option takes that back
		const coloured = applyAll(base, [
			{
				id: "e1",
				_tag: "SetPartStyle",
				layer: "card-inner",
				part: "btn-label",
				prop: "color",
				value: "red",
			},
		]).canvas
		assert.deepStrictEqual(combined(coloured, ["card", "card2"], "Variant", "v"), [])
		assert.deepStrictEqual(combined(coloured, ["card2", "card"], "Variant", "w"), [])
		// a value the first frame's instance sets that the other's lacks: the same
		const bought = applyAll(base, [
			{ id: "e2", _tag: "SetGiven", layer: "card-inner", part: "", prop: "words", value: "Buy" },
		]).canvas
		assert.deepStrictEqual(combined(bought, ["card", "card2"], "Variant", "x"), [])
		// a value only the other's sets is carried by its option
		assert.isAbove(combined(bought, ["card2", "card"], "Variant", "y").length, 0)
	})
})
