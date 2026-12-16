import { assert, describe, it } from "vitest"
import { detached, drawn, instanced, keptPart, textsOf, worded } from "../src/design/Components.ts"
import type { Layer } from "../src/design/Stage.ts"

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
	master: null,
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
		assert.deepStrictEqual(worded(use, label, "Save"), [
			{ _tag: "SetLayer", layer: "use", slot: "content", value: '{"label":"Save"}' },
		])
		assert.deepStrictEqual(worded(use, label, "Send"), [])
		assert.deepStrictEqual(worded({ ...use, content: '{"label":"Save"}' }, label, ""), [
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
		])
		// emptied where it is typed on the canvas, a field says it holds a lone line break: none
		assert.deepStrictEqual(worded({ ...use, content: '{"label":"Save"}' }, label, "\n"), [
			{ _tag: "SetLayer", layer: "use", slot: "content", value: "" },
		])
		assert.deepStrictEqual(worded(use, label, " \n"), [])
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
