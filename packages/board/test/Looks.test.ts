import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { lookedAt } from "../src/Looks.ts"
import { isRefused } from "../src/Refused.ts"

const made = (ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((canvas, op) => apply(canvas, op, () => true).canvas, empty)

const CANVAS = made([
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
	{ id: "2", _tag: "AddLayer", layer: "top", kind: "frame", home: { page: "p" }, place: "i" },
	{ id: "3", _tag: "AddLayer", layer: "card", kind: "frame", home: { parent: "top" }, place: "i" },
	{
		id: "4",
		_tag: "AddLayer",
		layer: "words",
		kind: "text",
		home: { parent: "card" },
		place: "i",
		content: "Hello",
	},
	{ id: "5", _tag: "SetLayer", layer: "words", slot: "name", value: "Greeting" },
	{ id: "6", _tag: "SetFont", family: "Brand", file: "/api/files/f1" },
])

const refusedAs = (canvas: Canvas, layer: string) => {
	try {
		lookedAt(canvas, layer)
	} catch (error) {
		return isRefused(error) ? error.tag : error
	}
	return "shown"
}

describe("a layer as it is looked at", () => {
	it("comes with the whole top frame it is in, its name and the design's fonts", () => {
		const look = lookedAt(CANVAS, "words")
		assert.strictEqual(look.layer, "words")
		assert.strictEqual(look.name, "Greeting")
		assert.isTrue(look.html.startsWith('<div data-layer="top"'))
		assert.include(look.html, "Hello")
		assert.deepStrictEqual(look.fonts, [{ family: "Brand", file: "/api/files/f1" }])
	})

	it("is refused when it is not there, or draws nothing: hidden, or in what is hidden or deleted", () => {
		assert.strictEqual(refusedAs(CANVAS, "nowhere"), "NotFound")
		const set = (layer: string, slot: "hidden" | "deleted"): Canvas =>
			apply(CANVAS, { id: "7", _tag: "SetLayer", layer, slot, value: "1" }).canvas
		assert.strictEqual(refusedAs(set("card", "hidden"), "words"), "BadInput")
		assert.strictEqual(refusedAs(set("words", "deleted"), "words"), "NotFound")
		assert.strictEqual(refusedAs(set("top", "deleted"), "words"), "NotFound")
	})

	it("is HTML that is XML too, so an SVG can hold it: every attribute has a value", () => {
		const hidden = apply(CANVAS, {
			id: "7",
			_tag: "SetLayer",
			layer: "words",
			slot: "hidden",
			value: "1",
		}).canvas
		const component = apply(hidden, {
			id: "8",
			_tag: "SetLayer",
			layer: "card",
			slot: "component",
			value: "1",
		}).canvas
		const { html } = lookedAt(component, "top")
		assert.include(html, 'hidden=""')
		assert.include(html, 'data-component=""')
	})
})
