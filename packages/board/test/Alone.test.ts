import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { aloneHtml, layerHtml } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { layerTailwind } from "../src/CanvasTailwind.ts"

// SEEN, each in a browser beside the canvas: a frame 640 wide with a padding of 32 opened 708 wide
// from its React code, its words in Times at 16px; one placed in its frame opened away from the
// corner, and its words lost the color and font they had from that frame.

const add = (
	layer: string,
	kind: Layer["kind"],
	parent: string | null,
	styles: Readonly<Record<string, string>>,
	content = "",
): Op => ({
	id: `add:${layer}`,
	_tag: "AddLayer",
	layer,
	kind,
	home: parent === null ? { page: "p" } : { parent },
	place: "i",
	name: layer,
	content,
	styles,
})

const CANVAS: Canvas = (
	[
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
		add("top", "frame", null, {
			position: "relative",
			left: "900px",
			width: "400px",
			color: "#b91c1c",
			"font-family": "Georgia",
		}),
		add("card", "frame", "top", {
			position: "absolute",
			left: "40px",
			top: "30px",
			width: "50%",
			"padding-top": "12px",
		}),
		add("words", "text", "card", { "font-size": "18px" }, "Hi"),
		add("plain", "frame", "top", { width: "10px", "flex-grow": "1" }),
		add(
			"icon",
			"vector",
			"top",
			{ width: "48px" },
			'<svg width="24" height="24" style="color: #7c3aed" viewBox="0 0 24 24"></svg>',
		),
	] satisfies ReadonlyArray<Op>
).reduce<Canvas>((canvas, op) => apply(canvas, op, () => true).canvas, empty)

const layer = (id: string): Layer => {
	const found = CANVAS.layers.get(id)
	if (found === undefined) {
		throw new Error(`No layer ${id}.`)
	}
	return found
}

describe("a layer out of its design", () => {
	it("says the type it had from what holds it, or from the canvas, and leaves its place behind", () => {
		assert.include(
			layerReact(CANVAS, layer("card")),
			'<div style={{ position: "relative", width: "50%", paddingTop: "12px", fontFamily: "Georgia", lineHeight: "1.5", color: "#b91c1c", boxSizing: "border-box" }}>',
		)
		const tailwind = layerTailwind(CANVAS, layer("card"))
		for (const name of [
			"relative",
			"w-1/2",
			"font-[family-name:Georgia]",
			"leading-normal",
			"text-[#b91c1c]",
		]) {
			assert.include(tailwind, name)
		}
		assert.notInclude(tailwind, "left-10")
		assert.include(
			aloneHtml(CANVAS, layer("words")),
			'style="font-size: 18px; font-family: Georgia; line-height: 1.5; color: #b91c1c"',
		)
	})

	it("says nothing of type where no words are, nor of a box with nothing to take in", () => {
		assert.include(layerReact(CANVAS, layer("plain")), '<div style={{ width: "10px" }} />')
	})

	it("is the size it was drawn at in a file, where what holds it decided that", () => {
		const html = aloneHtml(CANVAS, layer("card"), { size: { width: 200, height: 39.001 } })
		assert.include(html, "position: relative; width: 200px;")
		assert.include(html, "min-height: 39.01px")
	})

	it("has a drawing fill the sides its layer sets, and stand on no line", () => {
		assert.include(
			aloneHtml(CANVAS, layer("icon")),
			'<svg height="24" viewBox="0 0 24 24" style="display: block; color: #7c3aed" width="100%">',
		)
	})

	it("leaves a layer read in its design as it is there", () => {
		assert.include(
			layerHtml(CANVAS, layer("card"), { tokens: true }),
			'style="position: absolute; left: 40px; top: 30px; width: 50%; padding-top: 12px"',
		)
	})
})
