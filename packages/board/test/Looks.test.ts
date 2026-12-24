import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { drawingSrc, layerHtml } from "../src/CanvasHtml.ts"
import { framesOf, lookedAt } from "../src/Looks.ts"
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

describe("a drawing whose stroke is a token", () => {
	const svg = '<svg viewBox="0 0 24 24" stroke="var(--color-line)"><path d="M7 12l4 4"/></svg>'

	it("is a picture of it in the token's value, through every token between", () => {
		const src = drawingSrc(svg, [
			{ name: "color-line", value: "var(--color-ink)" },
			{ name: "color-ink", value: "#123456" },
		])
		assert.include(decodeURIComponent(src), 'stroke="#123456"')
		const quoted = drawingSrc(svg, [{ name: "color-line", value: 'red" onload="x' }])
		assert.include(decodeURIComponent(quoted), 'stroke="red&quot; onload=&quot;x"')
	})

	it("takes the value of its frame's mode, and keeps the token in what is copied", () => {
		const drawn = [
			{
				id: "7",
				_tag: "SetToken",
				token: "color-line",
				value: "#111111",
				dark: "#eeeeee",
			} as const,
			{
				id: "8",
				_tag: "AddLayer",
				layer: "icon",
				kind: "vector",
				home: { parent: "card" },
				place: "j",
				content: svg,
			} as const,
		].reduce<Canvas>((canvas, op) => apply(canvas, op).canvas, CANVAS)
		const dark = apply(drawn, {
			id: "9",
			_tag: "SetStyle",
			layer: "top",
			prop: "color-scheme",
			value: "dark",
		}).canvas
		const shown = (canvas: Canvas) => decodeURIComponent(lookedAt(canvas, "top").html)
		assert.include(shown(drawn), 'stroke="#111111"')
		assert.include(shown(dark), 'stroke="#eeeeee"')
		const top = dark.layers.get("top")
		assert.include(top === undefined ? "" : layerHtml(dark, top), 'stroke="var(--color-line)"')
	})
})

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
	// SEEN: no icon was in any saved picture, nor in what an agent was shown: read as XML, as a
	// picture's HTML is, an svg that doesn't say its namespace draws nothing
	it("draws a drawing as an image of it, as the stage does", () => {
		const svg = '<svg viewBox="0 0 24 24"><path d="M7 12l4 4"/></svg>'
		const icon = apply(CANVAS, {
			id: "7",
			_tag: "AddLayer",
			layer: "icon",
			kind: "vector",
			home: { parent: "card" },
			place: "j",
			content: svg,
			styles: { width: "48px" },
		}).canvas
		for (const { html } of [lookedAt(icon, "words"), framesOf(icon, ["words"])]) {
			assert.include(
				html,
				`<img data-layer="icon" data-kind="vector" style="width: 48px" src="${drawingSrc(svg)}">`,
			)
			assert.notInclude(html, "<svg")
		}
		// what is copied or read keeps its markup
		const top = icon.layers.get("top")
		assert.include(top === undefined ? "" : layerHtml(icon, top, { tokens: true }), svg)
	})
})
