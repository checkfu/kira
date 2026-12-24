import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { fontReplaced, fontsUsed } from "../src/FontsUsed.ts"
import { undoOps } from "../src/CanvasUndo.ts"

const made = (ops: ReadonlyArray<Op>, from: Canvas = empty): Canvas => {
	const { canvas, outcomes } = applyAll(from, ops, () => true)
	assert.deepStrictEqual([...new Set(outcomes)], ["applied"])
	return canvas
}

const layer = (
	id: string,
	kind: "frame" | "text",
	home: { readonly page: string } | { readonly parent: string },
	more: Partial<Extract<Op, { _tag: "AddLayer" }>> = {},
): Op => ({ id: `add-${id}`, _tag: "AddLayer", layer: id, kind, home, place: "i", ...more })

const FILE = "/api/files/brand"

/** A font named in every place one can be: each of Söhne's is missing. */
const CANVAS = made([
	{ id: "1", _tag: "AddPage", page: "p", name: "Page", place: "a" },
	{ id: "2", _tag: "SetFont", family: "Brand", file: FILE },
	{ id: "3", _tag: "SetToken", token: "font-body", value: '"Sohne", sans-serif' },
	{ id: "4", _tag: "SetToken", token: "brand", value: "#3355ff" },
	{
		id: "5",
		_tag: "SetTextStyle",
		style: "title",
		value: {
			fontFamily: "Sohne, serif",
			fontSize: "20px",
			fontWeight: "600",
			lineHeight: "1.2",
			letterSpacing: "0em",
		},
	},
	layer("screen", "frame", { page: "p" }),
	layer("carried", "text", { parent: "screen" }, { styles: { "font-family": "brand, serif" } }),
	layer("plain", "text", { parent: "screen" }, { styles: { "font-family": "system-ui" } }),
	layer("inter", "text", { parent: "screen" }, { styles: { "font-family": "Inter, system-ui" } }),
	layer("token", "text", { parent: "screen" }, { styles: { "font-family": "var(--font-body)" } }),
	layer("titled", "text", { parent: "screen" }),
	{ id: "6", _tag: "SetLayer", layer: "titled", slot: "textStyle", value: "title" },
	layer(
		"ranged",
		"text",
		{ parent: "screen" },
		{
			content: "one two",
			runs: [{ from: 4, to: 7, styles: { "font-family": "sohne", color: "red" } }],
		},
	),
	layer("chip", "frame", { page: "p" }),
	layer("label", "text", { parent: "chip" }, { content: "Chip" }),
	{ id: "7", _tag: "SetLayer", layer: "chip", slot: "component", value: "1" },
	{
		id: "8",
		_tag: "SetLayer",
		layer: "chip",
		slot: "props",
		value: JSON.stringify([
			{
				_tag: "Choice",
				id: "look",
				name: "Look",
				default: "a",
				options: [
					{ id: "a", name: "A", parts: {} },
					{ id: "b", name: "B", parts: { label: { styles: { "font-family": "Sohne" } } } },
				],
			},
		]),
	},
	layer("use", "frame", { parent: "screen" }),
	{ id: "9", _tag: "SetLayer", layer: "use", slot: "master", value: "chip" },
	{
		id: "10",
		_tag: "SetPartStyle",
		layer: "use",
		part: "label",
		prop: "font-family",
		value: "'Sohne'",
	},
	layer("gone", "text", { parent: "screen" }, { styles: { "font-family": "Futura" } }),
	{ id: "11", _tag: "SetLayer", layer: "gone", slot: "deleted", value: "1" },
])

describe("the fonts a design is set in", () => {
	it("says where each comes from, and the layers that name it wherever they do", () => {
		const used = fontsUsed(CANVAS)
		assert.deepStrictEqual(
			used.map(({ family, from }) => [family, from]),
			[
				["Brand", "carried"],
				["Inter", "builtIn"],
				["Sohne", "missing"],
				["system-ui", "builtIn"],
			],
		)
		assert.deepStrictEqual(used[2]?.layers.toSorted(), ["chip", "ranged", "titled", "token", "use"])
	})

	it("replaces one everywhere, and the undo of it brings every place back", () => {
		const changes = fontReplaced(CANVAS, "Sohne", '"Brand", sans-serif')
		const after = made(
			changes.map((change, at) => ({ ...change, id: `r${at}` })),
			CANVAS,
		)
		assert.deepStrictEqual(
			fontsUsed(after).map(({ family }) => family),
			["Brand", "Inter", "system-ui"],
		)
		// it goes on using its style, and its other word's color stays
		assert.strictEqual(after.layers.get("titled")?.textStyle, "title")
		assert.strictEqual(after.layers.get("ranged")?.runs?.[0]?.styles["color"], "red")
		assert.strictEqual(after.layers.get("token")?.styles.get("font-family"), "var(--font-body)")
		assert.isEmpty(fontReplaced(after, "Sohne", "Inter"))
		const back = made(undoOps(CANVAS, after, "undo"), after)
		assert.deepStrictEqual(fontsUsed(back), fontsUsed(CANVAS))
	})
})
