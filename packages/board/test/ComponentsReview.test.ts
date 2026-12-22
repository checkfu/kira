import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { copyOps } from "../src/DesignWrites.ts"
import { DesignAnswer, readDesign } from "../src/DesignReads.ts"
import { combined, detached, variantEdited } from "../src/InstanceEdits.ts"
import { drawnCanvas, drawnLayers } from "../src/Instances.ts"

// What a review of the components found, each as the result that is right: a combine keeps each
// frame's look, a source is kept and undone, props that cannot be read are refused.

const layerOf = (canvas: Canvas, id: string): Layer => {
	const layer = canvas.layers.get(id)
	if (layer === undefined) {
		throw new Error(`no layer ${id}`)
	}
	return layer
}

const edit = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas => applyAll(canvas, ops).canvas

/** An edit a helper made: each of its ops is taken, since a refused one would leave a half. */
const wholly = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas => {
	const done = applyAll(canvas, ops)
	ops.forEach((op, at) =>
		assert.include(["applied", "nothing"], done.outcomes[at], `${op._tag} ${op.id}`),
	)
	return done.canvas
}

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

describe("combining frames that hold an instance of their own, and rich text", () => {
	const held = applyAll(empty, [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		// a button with a text of its own, bound to a prop
		{ id: "2", _tag: "AddLayer", layer: "btn", kind: "frame", home: { page: "p" }, place: "1" },
		{
			id: "3",
			_tag: "AddLayer",
			layer: "btn-label",
			kind: "text",
			home: { parent: "btn" },
			place: "1",
			content: "Send",
		},
		{ id: "4", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
		{
			id: "5",
			_tag: "SetLayer",
			layer: "btn",
			slot: "props",
			value: JSON.stringify([{ _tag: "Text", id: "words", name: "Words", layer: "btn-label" }]),
		},
		// two frames alike in structure, each holding an instance of it with its own words, and
		// a text whose bold part is a different word
		{
			id: "6",
			_tag: "AddLayer",
			layer: "one",
			kind: "frame",
			home: { page: "p" },
			place: "6",
			styles: { left: "0px", top: "0px" },
		},
		{
			id: "7",
			_tag: "AddLayer",
			layer: "one-inner",
			kind: "frame",
			home: { parent: "one" },
			place: "1",
		},
		{ id: "8", _tag: "SetLayer", layer: "one-inner", slot: "master", value: "btn" },
		{ id: "9", _tag: "SetGiven", layer: "one-inner", part: "", prop: "words", value: "Buy" },
		{
			id: "10",
			_tag: "AddLayer",
			layer: "one-text",
			kind: "text",
			home: { parent: "one" },
			place: "2",
			content: "Hello there",
			runs: [{ from: 0, to: 5, styles: { "font-weight": "700" } }],
		},
		{
			id: "11",
			_tag: "AddLayer",
			layer: "two",
			kind: "frame",
			home: { page: "p" },
			place: "7",
			styles: { left: "200px", top: "40px" },
		},
		{
			id: "12",
			_tag: "AddLayer",
			layer: "two-inner",
			kind: "frame",
			home: { parent: "two" },
			place: "1",
		},
		{ id: "13", _tag: "SetLayer", layer: "two-inner", slot: "master", value: "btn" },
		{ id: "14", _tag: "SetGiven", layer: "two-inner", part: "", prop: "words", value: "Try" },
		{
			id: "15",
			_tag: "AddLayer",
			layer: "two-text",
			kind: "text",
			home: { parent: "two" },
			place: "2",
			content: "Hello there",
			runs: [{ from: 6, to: 11, styles: { "font-weight": "700" } }],
		},
	]).canvas
	/** What a frame draws: its instance's button's words, and where its own text's bold run starts. */
	const lookOf = (canvas: Canvas, frame: string) => {
		const drawn = [...drawnCanvas(canvas).layers.values()]
		const inside = drawn.filter((each) => each.parent === frame)
		const inner = inside.find((each) => each.kind === "frame")
		const words = drawn.find(
			(each) => each.id.startsWith(`${inner?.id ?? "~"}~`) && each.kind === "text",
		)
		return [words?.content, inside.find((each) => each.kind === "text")?.runs?.[0]?.from]
	}

	it("draws each variant with its own instance's words and its own bold run", () => {
		const was = [lookOf(held, "one"), lookOf(held, "two")]
		const after = edit(held, combined(held, ["one", "two"], "Variant", "v"))
		assert.deepStrictEqual([lookOf(after, "one"), lookOf(after, "two")], was)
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

	it("detached, keeps a slot's content once, in the frame that was the slot", () => {
		const after = wholly(withSlot, detached(withSlot, "use", "d"))
		const live = [...after.layers.values()].filter((layer) => !layer.deleted)
		assert.strictEqual(live.filter((layer) => layer.content === "Held").length, 1)
		const held = after.layers.get("extra")
		assert.strictEqual(held?.deleted, false)
		// its parent is a frame of the plain copy, not a drawn id
		assert.isFalse(held?.parent?.includes("~") ?? true)
		assert.strictEqual(after.layers.get(held?.parent ?? "")?.parent, "use")
		assert.strictEqual(after.layers.get("use")?.master, null)
	})

	it("a copy of the component with the slot is made whole, the slot a plain frame", () => {
		const copied = copyOps(withSlot, layerOf(withSlot, "card"), { page: "p" }, "9", "c")
		const after = wholly(withSlot, copied.ops)
		assert.strictEqual(after.layers.get(copied.copies.get("body") ?? "")?.opening, false)
	})

	it("a copy of an instance keeps its values for the component's props", () => {
		const valued = edit(withSlot, [
			{
				id: "30",
				_tag: "SetLayer",
				layer: "card",
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "t", name: "T", layer: "body" }]),
			},
			{ id: "31", _tag: "SetGiven", layer: "use", part: "", prop: "t", value: "Hi" },
		])
		const copied = copyOps(valued, layerOf(valued, "use"), { page: "p" }, "9", "c")
		const after = wholly(valued, copied.ops)
		assert.strictEqual(after.layers.get(copied.copies.get("use") ?? "")?.given.get("t"), "Hi")
	})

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
		const copied = copyOps(given.canvas, layerOf(given.canvas, "use"), { page: "p" }, "9", "copy")
		const after = drawnCanvas(wholly(given.canvas, copied.ops))
		for (const instance of ["use", copied.copies.get("use")]) {
			const drawn = after.layers.get(`${instance}~inner~t`)
			assert.strictEqual(drawn?.styles.get("color"), "red")
			assert.strictEqual(drawn?.content, "Hello")
		}
	})

	it("stays an instance, drawn once and as it was, when the instance holding it is detached", () => {
		const given = applyAll(nested, [
			{ id: "12", _tag: "SetGiven", layer: "use", part: "inner", prop: "v", value: "b" },
			{ id: "13", _tag: "SetGiven", layer: "use", part: "inner", prop: "words", value: "Hello" },
		]).canvas
		const before = drawnCanvas(given)
		const after = wholly(given, detached(given, "use", "d"))
		const live = [...after.layers.values()].filter((layer) => !layer.deleted)
		const inner = live.find((layer) => layer.parent === "use" && layer.master === "btn")
		assert.isDefined(inner)
		// nothing of what it draws was copied into it as layers of its own
		assert.isFalse(live.some((layer) => layer.parent === inner?.id))
		const drawnAfter = drawnCanvas(after)
		const text = [...drawnAfter.layers.values()].find((layer) => layer.id === `${inner?.id}~t`)
		assert.strictEqual(text?.content, "Hello")
		assert.strictEqual(text?.styles.get("color"), "red")
		assert.strictEqual(before.layers.get("use~inner~t")?.content, "Hello")
	})

	it("draws with the values the component's own instance holds", () => {
		const held = applyAll(nested, [
			{ id: "12", _tag: "SetGiven", layer: "inner", part: "", prop: "v", value: "b" },
		]).canvas
		assert.strictEqual(drawnCanvas(held).layers.get("use~inner~t")?.styles.get("color"), "red")
	})
})

describe("a swap prop", () => {
	const comp = (id: string, word: string, at: string): ReadonlyArray<Op> => [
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

describe("editing one variant of a choice", () => {
	const look = {
		_tag: "Choice" as const,
		id: "v",
		name: "Look",
		default: "a",
		options: [
			{ id: "a", name: "A", parts: {} },
			{ id: "b", name: "B", parts: { t: { styles: { color: "red", margin: "1px" } } } },
		],
	}
	const props = [look, { _tag: "Text" as const, id: "w", name: "Words", layer: "t" }]

	it("puts the edits into that option only, each at its path, and leaves the rest as it was", () => {
		const edited = variantEdited(props, "v", "b", [
			{ at: "t", edit: { _tag: "Style", prop: "color", value: "blue" } },
			{ at: "t", edit: { _tag: "Style", prop: "margin", value: null } },
			{ at: "u~t", edit: { _tag: "Hidden", hidden: true } },
		])
		const choice = edited?.find((each) => each._tag === "Choice")
		assert.deepStrictEqual(choice?._tag === "Choice" ? choice.options[0] : null, look.options[0])
		assert.deepStrictEqual(choice?._tag === "Choice" ? choice.options[1]?.parts : null, {
			t: { styles: { color: "blue" } },
			"u~t": { hidden: true },
		})
		assert.strictEqual(edited?.[1], props[1])
	})

	it("is nothing for a choice or option that is not there", () => {
		assert.isUndefined(variantEdited(props, "v", "nope", []))
		assert.isUndefined(variantEdited(props, "w", "b", []))
	})
})

describe("a component as React", () => {
	const component = applyAll(empty, [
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
			layer: "label",
			kind: "text",
			home: { parent: "body" },
			place: "5",
			content: "Send",
			styles: { color: "black" },
		},
		{
			id: "5",
			_tag: "AddLayer",
			layer: "icon",
			kind: "frame",
			home: { parent: "card" },
			place: "7",
		},
		{ id: "6", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
		{
			id: "7",
			_tag: "SetLayer",
			layer: "card",
			slot: "props",
			value: JSON.stringify([
				{ _tag: "Text", id: "t", name: "Label", layer: "body~label" },
				{ _tag: "Toggle", id: "s", name: "Show icon", layers: ["icon"], shown: true },
				{
					_tag: "Choice",
					id: "v",
					name: "Look",
					default: "a",
					options: [
						{ id: "a", name: "A", parts: {} },
						{ id: "b", name: "B", parts: { "body~label": { styles: { color: "red" } } } },
					],
				},
			]),
		},
	]).canvas

	const code = layerReact(component, layerOf(component, "card"))

	it("binds a text prop of a nested layer, with its words as the default", () => {
		assert.include(code, '{props.label ?? "Send"}')
	})

	it("hides a layer by a toggle the right way round: shown unless it says otherwise", () => {
		assert.include(code, "hidden={!(props.showIcon ?? true)}")
		assert.notInclude(code, "hidden={props.showIcon}")
	})

	it("draws a choice's option where it changes a layer, and reads it from the prop", () => {
		assert.include(code, '(props.look ?? "a") === "b"')
		assert.include(code, "red")
	})
})

describe("an instance that would draw itself", () => {
	const holder = applyAll(empty, [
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
		{ id: "5", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "6", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("is refused when a part of it is swapped to its own component", () => {
		const swapped = applyAll(holder, [
			{ id: "41", _tag: "SetPartLayer", layer: "use", part: "body", slot: "master", value: "card" },
		])
		assert.deepStrictEqual(swapped.outcomes, ["InsideItself"])
	})
})

describe("a drawing that would never end", () => {
	const holder = applyAll(empty, [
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
		{ id: "5", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
		{ id: "6", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
	]).canvas

	it("is refused in the prop definitions", () => {
		const swapped = applyAll(holder, [
			{
				id: "41",
				_tag: "SetLayer",
				layer: "card",
				slot: "props",
				value: JSON.stringify([
					{ _tag: "Swap", id: "s", name: "S", layer: "body", among: ["card"] },
				]),
			},
		])
		assert.deepStrictEqual(swapped.outcomes, ["InsideItself"])
		// what was refused leaves the component without props
		assert.strictEqual(holder.layers.get("card")?.props.length, 0)
	})

	it("is refused when an option would draw the component in itself, so it can never be chosen", () => {
		const declared = applyAll(holder, [
			{
				id: "41",
				_tag: "SetLayer",
				layer: "card",
				slot: "props",
				value: JSON.stringify([
					{
						_tag: "Choice",
						id: "v",
						name: "V",
						default: "a",
						options: [
							{ id: "a", name: "A", parts: {} },
							{ id: "b", name: "B", parts: { body: { master: "card" } } },
						],
					},
				]),
			},
		])
		assert.deepStrictEqual(declared.outcomes, ["InsideItself"])
		assert.strictEqual(declared.canvas.layers.get("card")?.props.length, 0)
	})

	it("is refused when a part's own value for a swap names what holds it", () => {
		const made = applyAll(empty, [
			{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
			{ id: "2", _tag: "AddLayer", layer: "dot", kind: "frame", home: { page: "p" }, place: "1" },
			{ id: "3", _tag: "SetLayer", layer: "dot", slot: "component", value: "1" },
			{ id: "4", _tag: "AddLayer", layer: "btn", kind: "frame", home: { page: "p" }, place: "3" },
			{
				id: "5",
				_tag: "AddLayer",
				layer: "btn-ic",
				kind: "frame",
				home: { parent: "btn" },
				place: "5",
			},
			{ id: "6", _tag: "SetLayer", layer: "btn-ic", slot: "master", value: "dot" },
			{ id: "7", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
			{
				id: "8",
				_tag: "SetLayer",
				layer: "btn",
				slot: "props",
				value: JSON.stringify([{ _tag: "Swap", id: "s", name: "S", layer: "btn-ic", among: [] }]),
			},
			{ id: "9", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "5" },
			{
				id: "10",
				_tag: "AddLayer",
				layer: "inner",
				kind: "frame",
				home: { parent: "card" },
				place: "5",
			},
			{ id: "11", _tag: "SetLayer", layer: "inner", slot: "master", value: "btn" },
			{ id: "12", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{ id: "13", _tag: "AddLayer", layer: "use", kind: "frame", home: { page: "p" }, place: "7" },
			{ id: "14", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
		])
		assert.deepStrictEqual(
			made.outcomes,
			Array.from({ length: 14 }, () => "applied"),
		)
		const swapped = applyAll(made.canvas, [
			{ id: "15", _tag: "SetGiven", layer: "use", part: "inner", prop: "s", value: "card" },
		])
		assert.deepStrictEqual(swapped.outcomes, ["InsideItself"])
	})
})

describe("undoing a value of a part that is an instance", () => {
	it("puts it back after it was emptied", () => {
		const btn = applyAll(empty, [
			{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
			{ id: "2", _tag: "AddLayer", layer: "btn", kind: "frame", home: { page: "p" }, place: "1" },
			{
				id: "3",
				_tag: "AddLayer",
				layer: "btn-t",
				kind: "text",
				home: { parent: "btn" },
				place: "5",
				content: "Buy",
			},
			{ id: "4", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
			{
				id: "5",
				_tag: "SetLayer",
				layer: "btn",
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "w", name: "W", layer: "btn-t" }]),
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
		const valued = applyAll(btn, [
			{ id: "12", _tag: "SetGiven", layer: "use", part: "inner", prop: "w", value: "Hello" },
		])
		assert.deepStrictEqual(valued.outcomes, ["applied"])
		const emptied = applyAll(valued.canvas, [
			{ id: "13", _tag: "SetGiven", layer: "use", part: "inner", prop: "w", value: null },
		])
		const back = edit(emptied.canvas, undoOps(valued.canvas, emptied.canvas, "u:"))
		assert.strictEqual(back.layers.get("use")?.parts.get("inner")?.given?.get("w"), "Hello")
	})
})
