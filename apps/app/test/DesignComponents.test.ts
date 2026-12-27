import { assert, describe, it } from "vitest"
import {
	componentsOf,
	detached,
	drawn,
	inserted,
	instanced,
	keptPart,
	textsOf,
	worded,
	wordedAt,
} from "../src/design/Components.ts"
import { pickedOf, restyled } from "../src/design/Picked.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { labelOf } from "../src/design/LayerLabels.ts"
import { partLabel } from "../src/design/Layers.ts"

// Components on the design page: what is drawn for an instance, and the edits made for one.

const layer = (id: string, parent: string | null, fields: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	page: parent === null ? "p" : null,
	parent,
	place: "i",
	name: id,
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	textStyle: null,
	link: null,
	styles: {},
	...fields,
})

// a button made a component, with a label and an icon frame holding a caption; an instance of it
const LAYERS: ReadonlyArray<Layer> = [
	layer("button", null, { component: true, styles: { padding: "8px", color: "blue" } }),
	layer("label", "button", { kind: "text", content: "Send", place: "a" }),
	layer("icon", "button", { place: "b" }),
	layer("caption", "icon", { kind: "text", content: "→" }),
	layer("use", null, { master: "button", place: "z", styles: { color: "red" } }),
]

describe("components on the design page", () => {
	it("draws an instance as its component, its own styles winning", () => {
		const all = drawn(LAYERS)
		assert.deepStrictEqual(all.find((each) => each.id === "use")?.styles, {
			padding: "8px",
			color: "red",
		})
		assert.strictEqual(all.find((each) => each.id === "use~icon~caption")?.parent, "use~icon")
		assert.strictEqual(keptPart("use~icon~caption"), "caption")
	})

	it("offers the component's texts for words, in their order, through its frames", () => {
		assert.deepStrictEqual(
			textsOf(LAYERS, "button").map((each) => each.id),
			["label", "caption"],
		)
	})

	it("gives an instance its own words, and gives the component's back for none or the same", () => {
		const use = LAYERS[4]!
		const label = LAYERS[1]!
		// its own words are the instance's change to the part the component draws
		assert.deepStrictEqual(worded(use, label, "Save"), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "label",
				slot: "content",
				value: "Save",
			},
		])
		// the component's own words again: the change is taken back
		assert.deepStrictEqual(worded(use, label, "Send"), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "label",
				slot: "content",
				value: null,
			},
		])
		// words the instance held the old way (in its content) leave in the same edit
		assert.deepStrictEqual(worded({ ...use, content: '{"label":"Save"}' }, label, ""), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "label",
				slot: "content",
				value: null,
			},
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
		])
		// emptied where it is typed on the canvas, a field says it holds a lone line break: none
		assert.deepStrictEqual(worded({ ...use, content: '{"label":"Save"}' }, label, "\n"), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "label",
				slot: "content",
				value: null,
			},
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
		])
		assert.deepStrictEqual(worded(use, label, " \n"), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "label",
				slot: "content",
				value: null,
			},
		])
	})

	it("makes an instance beside a component, or a copy of an instance with its own look", () => {
		const [add, master] = instanced(LAYERS, LAYERS[0]!, "fresh")
		assert.strictEqual(add?._tag === "AddLayer" && add.place > "i" && add.place < "z", true)
		assert.deepStrictEqual(master, {
			_tag: "SetLayer",
			layer: "fresh",
			slot: "master",
			value: "button",
		})
		const [copy] = instanced(LAYERS, LAYERS[4]!, "again")
		assert.deepStrictEqual(copy?._tag === "AddLayer" ? copy.styles : undefined, { color: "red" })
	})

	it("puts an instance clear of its component, to the right, and a copy of one a little off", () => {
		// SEEN: an instance made over its component lay exactly on it, and hid under it
		const button = layer("btn", null, {
			component: true,
			styles: { left: "40px", top: "20px", width: "200px", height: "100px" },
		})
		const [add] = instanced([button], button, "fresh")
		assert.strictEqual(add?._tag === "AddLayer" ? add.styles?.left : undefined, "264px")
		assert.strictEqual(add?._tag === "AddLayer" ? add.styles?.top : undefined, undefined)
		const use = layer("use2", null, {
			master: "btn",
			styles: { left: "264px", top: "20px", color: "red" },
		})
		const [copy] = instanced([button, use], use, "again")
		assert.strictEqual(copy?._tag === "AddLayer" ? copy.styles?.left : undefined, "274px")
		assert.strictEqual(copy?._tag === "AddLayer" ? copy.styles?.top : undefined, "30px")
		assert.strictEqual(copy?._tag === "AddLayer" ? copy.styles?.color : undefined, "red")
	})

	it("lists the components, in their order, and not what was deleted", () => {
		const more = [
			...LAYERS,
			layer("card", null, { component: true, place: "c", name: "Card" }),
			layer("gone", null, { component: true, place: "d", deleted: true }),
		]
		assert.deepStrictEqual(
			componentsOf(more).map((each) => each.id),
			["card", "button"],
		)
	})

	it("inserts an instance of a component on the page at a spot, or last inside a frame", () => {
		const button = LAYERS[0]!
		const [add, master] = inserted(LAYERS, button, "fresh", { page: "p", spot: { x: 300, y: 200 } })
		assert.deepStrictEqual(add?._tag === "AddLayer" ? add.home : undefined, { page: "p" })
		assert.deepStrictEqual(add?._tag === "AddLayer" ? add.styles : undefined, {
			left: "300px",
			top: "200px",
		})
		// after the last layer on the page, not over a place already taken
		assert.strictEqual(add?._tag === "AddLayer" && add.place > "z", true)
		assert.deepStrictEqual(master, {
			_tag: "SetLayer",
			layer: "fresh",
			slot: "master",
			value: "button",
		})
		// in a frame it is laid out by the frame: no offsets, and last among what the frame holds
		const frame = layer("frame", null, { place: "m" })
		const held = layer("held", "frame", { place: "q" })
		const [inside] = inserted([...LAYERS, frame, held], button, "again", {
			page: "p",
			spot: { x: 1, y: 2 },
			into: frame,
		})
		assert.deepStrictEqual(inside?._tag === "AddLayer" ? inside.home : undefined, {
			parent: "frame",
		})
		assert.isUndefined(inside?._tag === "AddLayer" ? inside.styles : "none")
		assert.strictEqual(inside?._tag === "AddLayer" && inside.place > "q", true)
	})

	it("does not put a component inside itself, or inside what is inside it", () => {
		const button = LAYERS[0]!
		const to = (into: Layer) =>
			inserted(LAYERS, button, "fresh", { page: "p", spot: { x: 5, y: 6 }, into })[0]
		for (const into of [button, LAYERS[2]!]) {
			const add = to(into)
			assert.deepStrictEqual(add?._tag === "AddLayer" ? add.home : undefined, { page: "p" })
		}
	})

	it("detaches an instance into layers of its own, with the component's look and its words", () => {
		const use = { ...LAYERS[4]!, content: '{"label":"Save"}' }
		const changes = detached([...LAYERS.slice(0, 4), use], use, "d-")
		assert.deepStrictEqual(changes.slice(0, 3), [
			{ _tag: "SetLayer", layer: "use", slot: "master", value: "" },
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
			{ _tag: "SetStyle", layer: "use", prop: "padding", value: "8px" },
		])
		const added = changes.flatMap((change) => (change._tag === "AddLayer" ? [change] : []))
		assert.deepStrictEqual(
			added.map((each) => [each.layer, each.home, each.content]),
			[
				["d-0", { parent: "use" }, "Save"],
				["d-1", { parent: "use" }, ""],
				["d-2", { parent: "d-1" }, "→"],
			],
		)
	})
})

describe("words at any depth of an instance", () => {
	it("are a change at the drawn path, runs included", () => {
		assert.deepStrictEqual(wordedAt(LAYERS, `use~icon${"~"}caption`, "Say", undefined), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: `icon~caption`,
				slot: "content",
				value: "Say",
			},
		])
	})
	it("leaves words the instance held the old way in the same edit", () => {
		const use = { ...LAYERS[4]!, content: '{"caption":"Old"}' }
		const changes = wordedAt([...LAYERS.slice(0, 4), use], `use~icon~caption`, "Say")
		assert.deepStrictEqual(changes, [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "icon~caption",
				slot: "content",
				value: "Say",
			},
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
		])
	})
	it("takes the change back for none, at any depth", () => {
		const use = {
			...LAYERS[4]!,
			parts: { "icon~caption": { content: "Say" } },
		}
		assert.deepStrictEqual(wordedAt([use], "use~icon~caption", "  "), [
			{
				_tag: "SetPartLayer",
				layer: "use",
				part: "icon~caption",
				slot: "content",
				value: null,
			},
		])
	})
})

describe("a part picked inside an instance", () => {
	it("says what is picked, and takes a style as the instance's change", () => {
		assert.deepStrictEqual(pickedOf("use"), { _tag: "kept", id: "use" })
		const picked = pickedOf("use~icon~caption")
		assert.deepStrictEqual(picked, {
			_tag: "part",
			id: "use~icon~caption",
			instance: "use",
			path: "icon~caption",
		})
		const { changes, refused } = restyled(picked!, [
			{ _tag: "SetStyle", layer: "use~icon~caption", prop: "color", value: "red" },
		])
		assert.isFalse(refused)
		assert.deepStrictEqual(changes, [
			{
				_tag: "SetPartStyle",
				layer: "use",
				part: "icon~caption",
				prop: "color",
				value: "red",
			},
		])
		// its name is not its own to change: the words say why, and nothing is sent
		const naming = restyled(picked!, [
			{ _tag: "SetLayer", layer: "use~icon~caption", slot: "name", value: "Mine" },
		])
		assert.isTrue(naming.refused)
		assert.deepStrictEqual(naming.changes, [])
		// SEEN: a token renamed while a part was picked was not renamed, and what named it went on the part
		const theme = [
			{ _tag: "SetToken" as const, token: "brand", value: "red" },
			{ _tag: "SetStyle" as const, layer: "frame", prop: "color", value: "var(--brand)" },
		]
		assert.deepStrictEqual(restyled(picked!, theme), { changes: theme, refused: false })
	})
})

// SEEN on live: an instance's overrides list named its part "lmpa6f6vpa0qc-2", the layer's id
describe("what an instance's change calls its part", () => {
	it("is the name or words of that layer of the component, at any depth, and the id only when it is gone", () => {
		const layers = [
			{ ...LAYERS[0]!, id: "card", name: "Card" },
			{ ...LAYERS[0]!, id: "caption", name: "", kind: "text" as const, content: "Save" },
		]
		assert.strictEqual(partLabel(layers, "card"), "Card")
		assert.strictEqual(partLabel(layers, "card~caption"), "Save")
		assert.strictEqual(partLabel(layers, "card~gone"), "gone")
	})
})

// SEEN (KIR-1361): a nameless frame was "frame" in Layers, Present and the comments, and "Frame"
// in its label on the canvas
describe("what Layers calls a nameless layer", () => {
	it("is its kind as a word, as the canvas's label says it, or a text's words", () => {
		const nameless = (kind: string, content = "") =>
			labelOf({ ...LAYERS[0]!, id: kind, name: "", kind, content })
		assert.strictEqual(nameless("frame"), "Frame")
		assert.strictEqual(nameless("image"), "Image")
		assert.strictEqual(nameless("vector"), "Vector")
		assert.strictEqual(nameless("text"), "Text")
		assert.strictEqual(nameless("text", "Save\nnow"), "Save now")
		assert.strictEqual(labelOf({ ...LAYERS[0]!, name: "card" }), "card")
	})

	// SEEN (KIR-1405): two nameless frames side by side were both "Frame"
	it("is numbered among the layers beside it called by the same word, as the canvas names one", () => {
		const frame = (id: string, name = "") => ({
			...LAYERS[0]!,
			id,
			name,
			kind: "frame",
			content: "",
		})
		const beside = [
			frame("a"),
			frame("b", "Hero"),
			frame("c"),
			{ ...frame("d"), kind: "image" },
			frame("e"),
		]
		assert.deepStrictEqual(
			beside.map((each) => labelOf(each, beside)),
			["Frame", "Hero", "Frame 2", "Image", "Frame 3"],
		)
	})

	it("numbers a large sibling list without reading every name again for every label", () => {
		let reads = 0
		const frames = Array.from({ length: 300 }, (_, index) => ({
			...layer(`f${index}`, null),
			get name() {
				reads++
				return ""
			},
		}))
		const listed = frames.map((frame) => labelOf(frame, frames))
		assert.strictEqual(listed.at(-1), "Frame 300")
		// One read per sibling to number them and one per requested label.
		assert.isAtMost(reads, 2 * frames.length)
		const reversed = frames.toReversed()
		assert.strictEqual(labelOf(frames[0]!, reversed), "Frame 300")
		assert.strictEqual(labelOf(frames[0]!, frames), "Frame")
	})
})

it("puts an instance below a CTA when the right edge of its phone would clip it", () => {
	const phone = layer("phone", null, {
		styles: { width: "390px", height: "844px", overflow: "hidden" },
	})
	const cta = layer("cta", "phone", {
		component: true,
		styles: { position: "absolute", left: "43px", top: "644px", width: "302px", height: "65px" },
	})
	const [add] = instanced([phone, cta], cta, "fresh")
	assert.deepStrictEqual(add?._tag === "AddLayer" ? [add.home, add.styles] : undefined, [
		{ parent: "phone" },
		{ top: "733px" },
	])
})
