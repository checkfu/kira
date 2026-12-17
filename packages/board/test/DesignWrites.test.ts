import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { changeOps, copyOps, wholeCanvasOps } from "../src/DesignWrites.ts"

const made = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((before, op) => {
		const { canvas: after, outcome } = apply(before, op)
		assert.strictEqual(outcome, "applied", `${op._tag} ${op.id}`)
		return after
	}, canvas)

const add = (layer: string, kind: string, home: string, content = "", page = false): Op => ({
	id: `add-${layer}`,
	_tag: "AddLayer",
	layer,
	kind,
	home: page ? { page: home } : { parent: home },
	place: `p${layer}`,
	content,
})
const set = (
	layer: string,
	slot: Extract<Op, { _tag: "SetLayer" }>["slot"],
	value: string,
): Op => ({ id: `${slot}-${layer}`, _tag: "SetLayer", layer, slot, value })

const HEADING = {
	fontFamily: "Inter",
	fontSize: "32px",
	fontWeight: "700",
	lineHeight: "1.2",
	letterSpacing: "0px",
}

describe("an agent's writes to a design", () => {
	it("a copy keeps text styles, links, instances and locks", () => {
		const canvas = made(empty, [
			{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
			{ id: "2", _tag: "SetTextStyle", style: "heading", value: HEADING },
			add("next", "frame", "one", "", true),
			add("screen", "frame", "one", "", true),
			add("button", "frame", "screen"),
			add("label", "text", "button", "Go"),
			set("button", "component", "1"),
			add("again", "frame", "screen"),
			set("again", "master", "button"),
			add("title", "text", "screen", "Hello"),
			set("title", "textStyle", "heading"),
			set("title", "link", "next"),
			set("title", "locked", "1"),
		])
		const source = canvas.layers.get("screen")
		assert.isDefined(source)
		const { ops, copies } = copyOps(canvas, source, { page: "one" }, "q", "new-")
		assert.sameMembers([...copies.keys()], ["screen", "button", "label", "again", "title"])
		const after = made(canvas, ops)
		const copy = (id: string) => after.layers.get(copies.get(id) ?? "")
		const title = copy("title")
		assert.deepStrictEqual(
			[title?.textStyle, title?.styles.get("font-size"), title?.link, title?.locked],
			["heading", "32px", "next", true],
		)
		assert.deepStrictEqual([copy("again")?.master, copy("button")?.component], ["button", false])
		assert.strictEqual(copy("label")?.parent, copies.get("button"))
	})

	it("a text given a text style follows it, whatever type is given with it", () => {
		const canvas = made(empty, [
			{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
			{ id: "2", _tag: "SetTextStyle", style: "heading", value: HEADING },
			add("screen", "frame", "one", "", true),
			add("title", "text", "screen", "Hello"),
		])
		const after = made(
			canvas,
			changeOps({ layer: "title", textStyle: "heading", styles: { "font-size": "40px" } }, "s-"),
		)
		assert.strictEqual(after.layers.get("title")?.styles.get("font-size"), "32px")
		assert.strictEqual(after.layers.get("title")?.styles.get("font-weight"), "700")
		assert.strictEqual(after.layers.get("title")?.textStyle, "heading")
	})
})

describe("an agent's changes to what an instance draws", () => {
	const instance = made(empty, [
		{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
		add("button", "frame", "one", "", true),
		add("label", "text", "button", "Send"),
		{ id: "3", _tag: "SetLayer", layer: "button", slot: "component", value: "1" },
		add("use", "frame", "one", "", true),
		set("use", "master", "button"),
	])

	it("a parts change writes the instance's overrides, each part and property its own", () => {
		const after = made(
			instance,
			changeOps(
				{
					layer: "use",
					parts: {
						label: { styles: { color: "red", "font-size": null }, text: "<b>Say</b>" },
					},
				},
				"s-",
			),
		)
		const change = after.layers.get("use")?.parts.get("label")
		assert.isDefined(change)
		assert.strictEqual(change?.styles?.get("color"), "red")
		// a null style takes that change off: the component's own draws again
		assert.strictEqual(change?.styles?.has("font-size"), false)
		assert.strictEqual(change?.content, "Say")
	})

	it("a drawn id names a part, and its styles become the instance's", () => {
		const after = made(
			instance,
			changeOps({ layer: "use~label", styles: { color: "red" } }, "s-", instance),
		)
		const change = after.layers.get("use")?.parts.get("label")
		assert.strictEqual(change?.styles?.get("color"), "red")
		// with the canvas read, the words the instance held the old way leave too
		assert.strictEqual(after.layers.get("use")?.parts.get("label")?.content, undefined)
	})

	it("a part's change at a path the component does not draw is refused", () => {
		const [op] = changeOps({ layer: "use", parts: { nothere: { styles: { color: "red" } } } }, "s-")
		assert.isDefined(op)
		const { outcome } = op === undefined ? { outcome: "NotAPart" } : apply(instance, op)
		assert.strictEqual(outcome, "NotAPart")
	})
})

describe("an agent's changes to an instance's props and a component's code link", () => {
	const withProps = made(empty, [
		{ id: "pg", _tag: "AddPage", page: "p", name: "Page 1", place: "5" },
		add("card", "frame", "p", "", true),
		add("label", "text", "card", "Send"),
		set("card", "component", "1"),
		set(
			"card",
			"props",
			JSON.stringify([{ _tag: "Text", id: "t1", name: "Title", layer: "label" }]),
		),
		add("use", "frame", "p", "", true),
		set("use", "master", "card"),
	])

	it("writes a value for a prop named by its name, and refuses a name the component lacks", () => {
		const after = made(
			withProps,
			changeOps({ layer: "use", given: { Title: "Hello" } }, "k:", withProps),
		)
		assert.strictEqual(after.layers.get("use")?.given.get("t1"), "Hello")
		assert.throws(
			() => changeOps({ layer: "use", given: { Nope: "x" } }, "k:", withProps),
			/no instance of a component with a prop named Nope/,
		)
	})

	it("links a component to its code, and unlinks it with null", () => {
		const linked = made(
			withProps,
			changeOps(
				{ layer: "card", source: { path: "src/Card.tsx", export: "Card" } },
				"k:",
				withProps,
			),
		)
		assert.deepStrictEqual(linked.layers.get("card")?.source, {
			path: "src/Card.tsx",
			export: "Card",
		})
		const gone = made(linked, changeOps({ layer: "card", source: null }, "j:", linked))
		assert.strictEqual(gone.layers.get("card")?.source, null)
	})
})

describe("a copy of a design file", () => {
	it("keeps an instance's values, a part's values, a component's props and its code link", () => {
		const canvas = made(empty, [
			{ id: "1", _tag: "AddPage", page: "one", name: "Page 1", place: "a" },
			add("btn", "frame", "one", "", true),
			add("label", "text", "btn", "Buy"),
			set("btn", "component", "1"),
			set(
				"btn",
				"props",
				JSON.stringify([{ _tag: "Text", id: "words", name: "Words", layer: "label" }]),
			),
			set("btn", "source", JSON.stringify({ path: "src/Btn.tsx", export: "Btn" })),
			add("card", "frame", "one", "", true),
			add("inner", "frame", "card"),
			set("inner", "master", "btn"),
			set("card", "component", "1"),
			add("use", "frame", "one", "", true),
			set("use", "master", "card"),
			add("plain", "frame", "one", "", true),
			set("plain", "master", "btn"),
			{ id: "g1", _tag: "SetGiven", layer: "use", part: "inner", prop: "words", value: "Hey" },
			{ id: "g2", _tag: "SetGiven", layer: "plain", part: "", prop: "words", value: "Hi" },
		])
		const after = made(empty, wholeCanvasOps(canvas, empty, "copy:"))
		const copy = (id: string) => after.layers.get(id)
		assert.deepStrictEqual(copy("btn")?.props, canvas.layers.get("btn")?.props)
		assert.deepStrictEqual(copy("btn")?.source, { path: "src/Btn.tsx", export: "Btn" })
		assert.deepStrictEqual(Object.fromEntries(copy("use")?.parts.get("inner")?.given ?? []), {
			words: "Hey",
		})
		assert.deepStrictEqual(Object.fromEntries(copy("plain")?.given ?? []), { words: "Hi" })
	})
})
