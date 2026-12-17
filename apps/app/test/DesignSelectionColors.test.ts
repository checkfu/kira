import { assert, describe, it } from "vitest"
import {
	isColor,
	isOpen,
	pickedWithin,
	pickingOf,
	recolorChanges,
	usedColors,
} from "../src/design/SelectionColors.ts"
import type { Layer } from "../src/design/StageTypes.ts"

const TOKENS = [
	{ name: "brand", value: "#3366ff" },
	{ name: "gap", value: "8px" },
]

const made = (id: string, over: Partial<Layer>): Layer => ({
	id,
	kind: "frame",
	name: "",
	content: "",
	parent: null,
	page: "p",
	place: "i",
	styles: {},
	hidden: false,
	locked: false,
	deleted: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	link: null,
	textStyle: null,
	...over,
})
const told = (layers: ReadonlyArray<Layer>) =>
	usedColors(layers, TOKENS).map(({ written, uses }) => `${written} ${uses}`)
const changed = (layer: Layer, from: string, to: string) =>
	recolorChanges([layer], { from, to }, TOKENS).map((change) =>
		"value" in change ? change.value : null,
	)

const open = (picking: string, recolor: { from: string; to: string } | null) =>
	isOpen("#00ff00", {
		picking: pickingOf(picking),
		recolor,
		used: usedColors([made("one", { styles: { color: "lime" } })], TOKENS),
		tokens: TOKENS,
	})

describe("the colors of what is picked", () => {
	it("are of the layers picked and all in them, but what is locked, deleted or beside them", () => {
		const layers = [
			made("card", {}),
			made("title", { parent: "card" }),
			made("shut", { parent: "card", locked: true }),
			made("under", { parent: "shut" }),
			made("gone", { parent: "card", deleted: true }),
			made("beside", {}),
		]
		assert.deepStrictEqual(
			pickedWithin(layers, ["card", "title"]).map((layer) => layer.id),
			["card", "title"],
		)
	})

	it("are counted once for each use, however each is written", () => {
		const border = Object.fromEntries(
			["top", "right", "bottom", "left"].map((side) => [`border-${side}-color`, "#f00"]),
		)
		assert.deepStrictEqual(
			told([
				made("one", { styles: { "background-color": "#FF0000", ...border } }),
				made("two", { styles: { color: "red", "box-shadow": "0 1px 2px rgb(0 0 0 / 0.5)" } }),
				made("three", {
					styles: {
						"background-image": "linear-gradient(90deg, rgb(255 0 0) 0%, transparent 100%)",
						"font-family": "Tan, Gold",
					},
				}),
			]),
			["#FF0000 4", "rgb(0 0 0 / 0.5) 1"],
		)
	})

	it("count a token by its name, when it is a color", () => {
		const styles = { color: "var(--brand)", "outline-color": "#3366ff", fill: "var(--gap)" }
		assert.deepStrictEqual(told([made("one", { styles })]), ["var(--brand) 1", "#3366ff 1"])
	})

	it("are found in a drawing's own markup, and not in its words or its names", () => {
		const drawing = made("one", {
			kind: "vector",
			content: `<svg><text fill="red">my color: blue</text><path stroke="url(#red)" style="fill:#0f0;stroke:red"/></svg>`,
		})
		assert.deepStrictEqual(told([drawing]), ["red 2", "#0f0 1"])
		assert.deepStrictEqual(changed(drawing, "#ff0000", "#111111"), [
			`<svg><text fill="#111111">my color: blue</text><path stroke="url(#red)" style="fill:#0f0;stroke:#111111"/></svg>`,
		])
	})

	it("change everywhere they are used, and nothing else does", () => {
		const layer = made("one", {
			styles: {
				color: "blue",
				"background-image": `url("/api/files/red"), linear-gradient(red, blue)`,
				"box-shadow": "0 1px 2px color-mix(in srgb, #f00 0%, transparent)",
			},
		})
		assert.deepStrictEqual(changed(layer, "#ff0000", "var(--brand)"), [
			`url("/api/files/red"), linear-gradient(var(--brand), blue)`,
			"0 1px 2px color-mix(in srgb, var(--brand) 0%, transparent)",
		])
		assert.deepStrictEqual(changed(layer, "#00ff00", "red"), [])
	})

	it("change only to what is a color", () => {
		assert.isTrue(
			["#fff", "red", "var(--brand)", "transparent"].every((each) => isColor(each, TOKENS)),
		)
		assert.isFalse(["banana", "", "var(--gap)", "1px"].some((each) => isColor(each, TOKENS)))
	})

	it("keep a row open when its color has become another", () => {
		assert.isTrue(open("#00ff00", null))
		assert.isTrue(open("#ff0000", { from: "#ff0000", to: "lime" }))
		assert.isFalse(open("#ff0000", null))
	})
})
