import { assert, describe, it } from "@effect/vitest"
import { applyAll, empty, tokensFor } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { aloneHtml, fromHtml } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { layerTailwind } from "../src/CanvasTailwind.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { readTheme, themeCss } from "../src/ThemeCss.ts"
import { modesOf } from "../src/TokenKinds.ts"
import { tokensOf } from "../src/Canvas.ts"

const token = (name: string, value: string, more: Partial<Op & { _tag: "SetToken" }> = {}): Op => ({
	_tag: "SetToken",
	id: `t:${name}:${JSON.stringify(more)}`,
	token: name,
	value,
	...more,
})
const frame = (
	layer: string,
	home: { page: string } | { parent: string },
	styles: Record<string, string>,
): Op => ({
	_tag: "AddLayer",
	id: `l:${layer}`,
	layer,
	kind: "frame",
	home,
	place: layer,
	name: layer,
	content: "",
	styles,
})
const PAPER = "var(--color-paper)"
const OPS: ReadonlyArray<Op> = [
	{ _tag: "AddPage", id: "p", page: "p", name: "Page", place: "a" },
	token("color-base", "#ffffff", { dark: "#111111", modes: { "brand-b": "#ffeecc" } }),
	token("color-paper", "var(--color-base)"),
	token("spacing-gap", "16px", { modes: { compact: "8px" } }),
	frame("a", { page: "p" }, { "background-color": PAPER }),
	frame("b", { page: "p" }, { mode: "dark", "background-color": PAPER }),
	frame("c", { page: "p" }, { mode: "brand-b", "background-color": PAPER }),
	frame("b1", { parent: "b" }, { mode: "brand-b", "background-color": PAPER }),
	frame("b2", { parent: "b" }, { mode: "default", "background-color": PAPER }),
	frame("b3", { parent: "b" }, { mode: "gone", "background-color": PAPER }),
	frame("d", { page: "p" }, { mode: "compact", "row-gap": "var(--spacing-gap)" }),
	frame("e", { page: "p" }, { "color-scheme": "dark", "background-color": PAPER }),
]
const made = (more: ReadonlyArray<Op> = [], from: Canvas = empty): Canvas => {
	const { canvas, outcomes } = applyAll(from, from === empty ? [...OPS, ...more] : more)
	assert.isTrue(
		outcomes.every((each) => each === "applied"),
		String(outcomes),
	)
	return canvas
}
const CANVAS = made()
const at = (canvas: Canvas, layer: string) => {
	const found = canvas.layers.get(layer)
	assert.isDefined(found)
	return found!
}
const valueAt = (canvas: Canvas, layer: string, name: string) =>
	tokensFor(canvas, at(canvas, layer)).find((each) => each.name === name)?.value

describe("a design's modes", () => {
	it("are the names its tokens have values for, and a frame takes the nearest one said", () => {
		assert.deepStrictEqual(modesOf(tokensOf(CANVAS)), ["dark", "brand-b", "compact"])
		assert.deepStrictEqual(
			["a", "b", "c", "b1", "b2", "b3", "d", "e"].map((layer) =>
				valueAt(CANVAS, layer, "color-base"),
			),
			["#ffffff", "#111111", "#ffeecc", "#ffeecc", "#ffffff", "#111111", "#ffffff", "#111111"],
		)
		assert.strictEqual(valueAt(CANVAS, "d", "spacing-gap"), "8px")
	})

	it("are defined again in a frame of another mode, aliases with them, wherever it is written", () => {
		const html = aloneHtml(CANVAS, at(CANVAS, "b"))
		const inner = html.split("\n").find((line) => line.includes('data-layer="b1"')) ?? ""
		assert.include(inner, "--color-base: #ffeecc")
		assert.include(inner, "--color-paper: var(--color-base)")
		assert.include(inner, "color-scheme: light")
		assert.include(html.split("\n")[0] ?? "", "color-scheme: dark")
		assert.notInclude(html, " mode:")
		assert.notInclude(
			html.split("\n").find((line) => line.includes('data-layer="b3"')) ?? "",
			"--color-base",
		)
		assert.include(layerReact(CANVAS, at(CANVAS, "b")), '"--color-base": "#ffeecc"')
		assert.include(layerTailwind(CANVAS, at(CANVAS, "b")), "[--color-base:#ffeecc]")
	})

	it("are set one at a time, undone, and refused a value of another kind or a circle", () => {
		const set = [
			token("spacing-gap", "16px", { id: "s", modes: { "brand-b": "20px", compact: null } }),
		]
		const now = made(set, CANVAS)
		assert.deepStrictEqual(now.tokens.get("spacing-gap")?.modes, { "brand-b": "20px" })
		const back = made(undoOps(CANVAS, now, "u"), now)
		assert.deepStrictEqual(back.tokens.get("spacing-gap")?.modes, { compact: "8px" })
		for (const modes of [
			{ compact: "#ffffff" },
			{ default: "8px" },
			{ dark: "8px" },
			{ "Not One": "8px" },
			Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m-${i}`, "8px"])),
		]) {
			assert.notStrictEqual(
				applyAll(CANVAS, [token("spacing-gap", "16px", { modes })]).outcomes[0],
				"applied",
				JSON.stringify(modes),
			)
		}
		assert.notStrictEqual(
			applyAll(CANVAS, [token("color-base", "#fff", { modes: { loop: PAPER } })]).outcomes[0],
			"applied",
		)
	})

	it("come back from the CSS they are copied as", () => {
		const tokens = tokensOf(CANVAS).map(({ deleted: _, ...each }) => each)
		assert.deepStrictEqual(readTheme(themeCss(tokens)).tokens, tokens)
	})

	it("are read from a frame's style as it is drawn", () => {
		const read = fromHtml('<div style="mode: compact; width: 200px"></div>')
		assert.strictEqual(
			typeof read === "string" ? "" : read.layers[0]?.styles.get("mode"),
			"compact",
		)
	})
})
