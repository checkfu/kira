import { assert, describe, it } from "vitest"
import { applyAll, checkStyle, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { aloneHtml, fromHtml, layerHtml } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { layerTailwind } from "../src/CanvasTailwind.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { drawnCanvas } from "../src/Instances.ts"

type Bare = Op extends infer One ? (One extends Op ? Omit<One, "id"> : never) : never

const built = (ops: ReadonlyArray<Bare>, on: Canvas = empty, stem = "op"): Canvas => {
	const { canvas, outcomes } = applyAll(
		on,
		ops.map((op, at) => ({ ...op, id: `${stem}${at}` })),
	)
	assert.deepStrictEqual(
		outcomes.filter((each) => each !== "applied"),
		[],
	)
	return canvas
}

const add = (
	layer: string,
	home: { page: string } | { parent: string },
	kind: string,
	styles: Record<string, string>,
	content = "",
): Bare => ({ _tag: "AddLayer", layer, home, kind, place: layer, name: layer, styles, content })

/** A card with a button in it: the button and its words both change as it is pointed at. */
const CARD = built([
	{ _tag: "AddPage", page: "p", name: "Page", place: "a" },
	add("card", { page: "p" }, "frame", { width: "200px" }),
	add("buy", { parent: "card" }, "frame", {
		press: "button",
		display: "flex",
		"background-color": "#111111",
		"hover:background-color": "#333333",
		"focus:outline-width": "2px",
		"focus:outline-style": "solid",
		"disabled:opacity": "0.5",
	}),
	add("label", { parent: "buy" }, "text", { color: "#eeeeee", "hover:color": "#ffffff" }, "Buy"),
])

const layerOf = (canvas: Canvas, id: string) => {
	const layer = canvas.layers.get(id)
	if (layer === undefined) {
		throw new Error(`no ${id}`)
	}
	return layer
}

describe("a layer's look in a state", () => {
	it("is checked as the property is, and holds nothing that would reach the next rule", () => {
		assert.isTrue(checkStyle("hover:background-color", "#fff"))
		assert.isFalse(checkStyle("hover:background-color", "linear-gradient(red, blue)"))
		assert.isFalse(checkStyle("hovering:color", "#fff"))
		assert.isFalse(checkStyle("hover:nothing", "1px"))
		assert.isFalse(checkStyle("hover:press", "button"))
		assert.isFalse(checkStyle("hover:color", "red /* and on"))
		assert.isFalse(checkStyle("hover:font-family", '"Inter'))
		assert.isTrue(checkStyle("press", "disabled"))
		assert.isFalse(checkStyle("press", "yes"))
	})

	it("is put back by an undo", () => {
		const after = built(
			[{ _tag: "SetStyle", layer: "buy", prop: "hover:background-color", value: "#ff0000" }],
			CARD,
			"more",
		)
		const { canvas } = applyAll(after, undoOps(CARD, after, "undo"))
		assert.strictEqual(layerOf(canvas, "buy").styles.get("hover:background-color"), "#333333")
	})

	it("is written for an agent beside the property, and read back the same", () => {
		const html = layerHtml(CARD, layerOf(CARD, "card"))
		assert.include(html, '<button type="button" data-layer="buy"')
		assert.include(html, "hover:background-color: #333333")
		const read = fromHtml(html)
		if (typeof read === "string") {
			throw new Error(read)
		}
		assert.deepStrictEqual(read.left, [])
		const buy = read.layers[0]?.inside[0]
		assert.deepStrictEqual(
			Object.fromEntries(buy?.styles ?? []),
			Object.fromEntries(layerOf(CARD, "buy").styles),
		)
		assert.strictEqual(buy?.inside[0]?.styles.get("hover:color"), "#ffffff")
	})

	it("reads a button as a frame about its words, and a shorthand in a state", () => {
		const read = fromHtml(
			'<button disabled style="background: #111; hover:border: 1px solid #333">Buy <b>now</b></button>',
		)
		if (typeof read === "string") {
			throw new Error(read)
		}
		const [button] = read.layers
		assert.strictEqual(button?.kind, "frame")
		assert.strictEqual(button?.styles.get("press"), "disabled")
		assert.strictEqual(button?.styles.get("hover:border-top-color"), "#333")
		assert.deepStrictEqual(
			button?.inside.map((each) => [each.kind, each.content]),
			[["text", "Buy now"]],
		)
		assert.deepStrictEqual(read.left, [])
	})
})

describe("a layer's states, shown", () => {
	it("are rules beside the HTML, later states over earlier, a label's from its button", () => {
		const lines = aloneHtml(CARD, layerOf(CARD, "card")).split("\n")
		const ends = lines.indexOf("</style>")
		assert.notInclude(lines.slice(ends).join("\n"), "hover")
		assert.notInclude(lines.slice(ends).join("\n"), "press:")
		assert.deepStrictEqual(lines.slice(2, ends), [
			'[data-layer="buy"]:where(:hover:not(:disabled)) { background-color: #333333 !important; }',
			':where([data-layer="buy"]:hover:not(:disabled)) [data-layer="label"] { color: #ffffff !important; }',
			'[data-layer="buy"]:where(:focus-visible) { outline-width: 2px !important; outline-style: solid !important; }',
			'[data-layer="buy"]:where(:disabled) { opacity: 0.5 !important; }',
		])
	})

	it("of a label alone are its own: the button it was in is not there", () => {
		assert.include(
			aloneHtml(CARD, layerOf(CARD, "label")),
			'[data-layer="label"]:where(:hover:not(:disabled)) { color: #ffffff !important; }',
		)
	})

	it("come from the component in an instance, which may change them", () => {
		const page = built(
			[
				{ _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
				add("use", { page: "p" }, "frame", {}),
				{ _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
				{
					_tag: "SetPartStyle",
					layer: "use",
					part: "buy",
					prop: "hover:background-color",
					value: "#00ff00",
				},
				{ _tag: "SetPartStyle", layer: "use", part: "buy", prop: "press", value: "disabled" },
			],
			CARD,
			"instance",
		)
		const drawn = layerOf(drawnCanvas(page), "use~buy")
		assert.strictEqual(drawn.styles.get("hover:background-color"), "#00ff00")
		assert.include(aloneHtml(page, layerOf(page, "use")), '<button type="button" disabled=""')
		assert.include(
			aloneHtml(page, layerOf(page, "use")),
			'[data-layer="use~buy"]:where(:hover:not(:disabled)) { background-color: #00ff00 !important; }',
		)
	})

	it("are left out of a picture, which no one points at", () => {
		const html = layerHtml(CARD, layerOf(CARD, "card"), { pictures: true })
		assert.notInclude(html, "<button")
		assert.notInclude(html, "hover:")
	})

	it("are classes and a style element in React, and variants in Tailwind", () => {
		const react = layerReact(CARD, layerOf(CARD, "card"))
		assert.include(react, '<button type="button" className="Buy-1"')
		assert.include(
			react,
			".Buy-1:where(:hover:not(:disabled)) { background-color: #333333 !important; }",
		)
		assert.include(
			react,
			":where(.Buy-1:hover:not(:disabled)) .Label-2 { color: #ffffff !important; }",
		)
		assert.notInclude(react, '"hover')
		const tailwind = layerTailwind(CARD, layerOf(CARD, "card"))
		assert.include(tailwind, "enabled:hover:bg-[#333333]")
		assert.include(tailwind, "focus-visible:[outline-width:2px]")
		assert.include(tailwind, "group-enabled:group-hover:text-white")
		assert.include(tailwind, "disabled:opacity-50")
	})
})
