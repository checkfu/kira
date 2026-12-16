import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { drawnCanvas } from "../src/Instances.ts"
import { detached, PLACEMENT, resetInstance } from "../src/InstanceEdits.ts"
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
		const ops = resetInstance(made, "use")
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
		assert.deepStrictEqual(resetInstance(made, "button"), [])
		assert.isTrue(PLACEMENT.has("left"))
		assert.isTrue(PLACEMENT.has("grid-area"))
		assert.isFalse(PLACEMENT.has("width"))
	})
})
