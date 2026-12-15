import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { fromHtml, layerHtml } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { FIRST_SHADER, shaderIn, shaderText, stillOf } from "../src/Shader.ts"

// A shader layer: its settings checked, written out and read back.

const content = shaderText(FIRST_SHADER)
const add = (held: string): Op => ({
	id: "3",
	_tag: "AddLayer",
	layer: "glow",
	kind: "shader",
	home: { parent: "card" },
	place: "i",
	name: "Glow",
	content: held,
	styles: { width: "200px", height: "100px" },
})
const card = (
	[
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
		{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "i" },
	] as ReadonlyArray<Op>
).reduce((canvas: Canvas, op) => apply(canvas, op).canvas, empty)

describe("a shader layer", () => {
	it("holds settings it can be drawn with, and nothing else", () => {
		const added = apply(card, add(content))
		assert.strictEqual(added.outcome, "applied")
		const set = (value: string) =>
			apply(added.canvas, { id: "4", _tag: "SetLayer", layer: "glow", slot: "content", value })
		assert.strictEqual(set(shaderText({ ...FIRST_SHADER, effect: "dots" })).outcome, "applied")
		for (const wrong of [
			"",
			"words",
			"{}",
			JSON.stringify({ ...FIRST_SHADER, effect: "fire" }),
			JSON.stringify({ ...FIRST_SHADER, colors: ["#ffffff"] }),
			JSON.stringify({ ...FIRST_SHADER, colors: ["#ffffff", "red;x:url(a)"] }),
			JSON.stringify({ ...FIRST_SHADER, speed: 100 }),
		]) {
			assert.strictEqual(apply(card, add(wrong)).outcome, "BadValue", wrong)
			assert.strictEqual(set(wrong).outcome, "BadValue", wrong)
		}
	})

	it("is written with its settings and its still look, and read back as it was", () => {
		const { canvas } = apply(card, add(content))
		const layer = canvas.layers.get("glow")
		assert.isDefined(layer)
		const html = layerHtml(canvas, layer)
		assert.include(html, `background-image: ${stillOf(content)}`)
		const read = fromHtml(html)
		assert.isObject(read)
		const [only] = typeof read === "string" ? [] : read.layers
		assert.strictEqual(only?.kind, "shader")
		assert.deepStrictEqual(shaderIn(only?.content ?? ""), FIRST_SHADER)
		assert.deepStrictEqual(
			[...(only?.styles ?? [])],
			[
				["width", "200px"],
				["height", "100px"],
			],
		)
		assert.include(layerReact(canvas, layer, ""), "linear-gradient(135deg")
	})

	it("says so when its settings can't be read, and is a frame then", () => {
		const read = fromHtml('<div data-kind="shader" data-shader="fire"></div>')
		assert.isObject(read)
		if (typeof read !== "string") {
			assert.strictEqual(read.layers[0]?.kind, "frame")
			assert.lengthOf(read.left, 1)
		}
	})
})
