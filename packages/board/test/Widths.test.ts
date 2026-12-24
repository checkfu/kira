import { Predicate } from "effect"
import { assert, describe, it } from "vitest"
import { applyAll, checkStyle, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { aloneHtml, fromHtml, layerHtml, picturesHtml } from "../src/CanvasHtml.ts"
import { readJsx } from "../src/CanvasJsx.ts"
import { layerOutline } from "../src/CanvasOutline.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { layerTailwind } from "../src/CanvasTailwind.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { inKey, readKey, stateRules } from "../src/States.ts"
import { stylesAt } from "../src/Widths.ts"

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

const THREE = "repeat(3, minmax(0, 1fr))"

/** Prices: one column, and three from the tablet's width up. */
const PRICES = built([
	{ _tag: "AddPage", page: "p", name: "Page", place: "a" },
	{ _tag: "SetToken", token: "breakpoint-tablet", value: "800px" },
	add("prices", { page: "p" }, "frame", { width: "1280px" }),
	add("grid", { parent: "prices" }, "frame", {
		display: "grid",
		"grid-template-columns": "minmax(0, 1fr)",
		"wide-tablet:grid-template-columns": THREE,
	}),
	add("card", { parent: "grid" }, "frame", {
		"background-color": "#eeeeee",
		"hover:background-color": "#dddddd",
		"pressed:background-color": "#bbbbbb",
		"wide-tablet:background-color": "#ffffff",
		"wide-tablet+hover:background-color": "#cccccc",
	}),
])

const layerOf = (canvas: Canvas, id: string) => canvas.layers.get(id) ?? assert.fail(`no ${id}`)

const at = (width: string): Canvas =>
	built([{ _tag: "SetStyle", layer: "prices", prop: "width", value: width }], PRICES, "size")

describe("a look from a width up", () => {
	it("is named for the width, alone or with a state, and checked as the property is", () => {
		assert.deepStrictEqual(readKey("wide-md:gap"), { width: "md", prop: "gap" })
		assert.deepStrictEqual(readKey("wide-768+hover:color"), {
			width: "768",
			state: "hover",
			prop: "color",
		})
		assert.strictEqual(inKey({ state: "hover", width: "md" }, "color"), "wide-md+hover:color")
		assert.isTrue(checkStyle("wide-md:row-gap", "8px"))
		assert.isFalse(checkStyle("wide-md:nothing", "8px"))
		assert.isFalse(checkStyle("wide-md+hovering:color", "#fff"))
		assert.isFalse(checkStyle("wide-md:press", "button"))
		assert.isFalse(checkStyle("wide-md:color", "red /* and on"))
	})

	it("lays each width it has reached over the last, narrowest first, and a state over both", () => {
		const styles = [
			["wide-lg:row-gap", "30px"],
			["row-gap", "10px"],
			["wide-600:row-gap", "20px"],
			["wide-lg+hover:color", "#fff"],
		] as const
		const said = (width: number | undefined) => [...(stylesAt(styles, width, [], false) ?? [])]
		assert.deepStrictEqual(said(undefined), [["row-gap", "10px"]])
		assert.deepStrictEqual(said(599), [["row-gap", "10px"]])
		assert.deepStrictEqual(said(600), [["row-gap", "20px"]])
		assert.deepStrictEqual(said(1024), [
			["row-gap", "30px"],
			["hover:color", "#fff"],
		])
		// nothing to change: the same styles
		assert.isUndefined(stylesAt([["row-gap", "10px"]], 600, [], false))
		// a frame can't be another width at the width it is
		assert.deepStrictEqual([...(stylesAt([["wide-md:width", "9px"]], 900, [], true) ?? [])], [])
	})

	it("is drawn at the width of its top frame, and kept in what an agent reads", () => {
		assert.include(picturesHtml(at("1280px"), layerOf(PRICES, "prices")), THREE)
		assert.notInclude(picturesHtml(at("390px"), layerOf(PRICES, "prices")), THREE)
		assert.notInclude(aloneHtml(PRICES, layerOf(PRICES, "prices"), { width: 390 }), THREE)
		const html = layerHtml(PRICES, layerOf(PRICES, "prices"))
		assert.include(html, `wide-tablet:grid-template-columns: ${THREE}`)
		const read = fromHtml(html)
		assert(typeof read !== "string")
		assert.include(
			JSON.stringify(read, (_, each: unknown) => (Predicate.isMap(each) ? [...each] : each)),
			"wide-tablet+hover:background-color",
		)
		assert.include(layerOutline(PRICES, layerOf(PRICES, "prices"), {}), "changes from tablet wide")
	})

	it("is put back by an undo", () => {
		const prop = "wide-tablet:grid-template-columns"
		const after = built([{ _tag: "SetStyle", layer: "grid", prop, value: null }], PRICES, "more")
		assert.isFalse(layerOf(after, "grid").styles.has(prop))
		const { canvas } = applyAll(after, undoOps(PRICES, after, "undo"))
		assert.strictEqual(layerOf(canvas, "grid").styles.get(prop), THREE)
	})

	it("answers to the window once written as a page, a state's rules after every width's", () => {
		const rules = stateRules(
			[layerOf(PRICES, "card")],
			() => undefined,
			() => ".c",
			[["tablet", 800]],
		)
		assert.deepStrictEqual(
			rules.split("\n").map((line) => line.trim()),
			[
				"@media (width >= 800px) {",
				".c { background-color: #ffffff !important; }",
				"}",
				".c:where(:hover:not(:disabled)) { background-color: #dddddd !important; }",
				"@media (width >= 800px) {",
				".c:where(:hover:not(:disabled)) { background-color: #cccccc !important; }",
				"}",
				".c:where(:active:not(:disabled)) { background-color: #bbbbbb !important; }",
			],
		)
		for (const page of [
			aloneHtml(PRICES, layerOf(PRICES, "prices"), { page: true }),
			layerReact(PRICES, layerOf(PRICES, "prices")),
		]) {
			assert.include(page, "@media (width >= 800px) {")
			assert.include(page, "100%")
			assert.notInclude(page, "1280px")
		}
	})

	it("is Tailwind's breakpoints, a stronger state said again over a weaker one's", () => {
		const code = layerTailwind(PRICES, layerOf(PRICES, "prices"))
		assert.include(code, "--breakpoint-tablet: 50rem;")
		assert.include(code, "w-full")
		assert.include(code, "tablet:grid-cols-3")
		assert.include(code, "tablet:bg-white")
		assert.include(code, "tablet:hover:bg-[#cccccc]")
		assert.include(code, "tablet:active:bg-[#bbbbbb]")
	})

	it("comes back from its code", () => {
		for (const [code, width] of [
			[layerTailwind(PRICES, layerOf(PRICES, "prices")), "tablet"],
			[layerReact(PRICES, layerOf(PRICES, "prices")), "800"],
			['<div className="grid min-[50rem]:grid-cols-3 min-[50rem]:hover:bg-white" />', "800"],
		] as const) {
			const read = readJsx(code, { tokens: ["breakpoint-tablet"], origin: "" })
			assert("html" in read)
			assert.include(read.html, `wide-${width}:grid-template-columns`)
			assert.include(read.html, `wide-${width}+hover:background-color`)
			assert.include(read.html, "width: 1280px")
			assert.deepStrictEqual(read.left, [])
		}
	})
})
