import { PROPERTIES } from "@kira/board/Canvas"
import { assert, describe, it } from "vitest"
import { typedStyles } from "../src/design/InspectorOther.ts"
import { otherStyles, OWNERS } from "../src/design/Owned.ts"
import type { Layer } from "../src/design/StageTypes.ts"

const made = (kind: Layer["kind"], styles: Readonly<Record<string, string>>): Layer => ({
	id: "one",
	kind,
	name: "",
	content: "",
	parent: null,
	page: "p",
	place: "i",
	styles,
	hidden: false,
	locked: false,
	deleted: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	link: null,
	textStyle: null,
})
const names = (layer: Layer, parent?: Layer) => otherStyles(layer, parent).map(([prop]) => prop)

describe("the styles no control shows", () => {
	it("are those a bot wrote that the inspector has no field for", () => {
		const styles = { "margin-top": "12px", "aspect-ratio": "16/9", width: "320px", color: "red" }
		assert.deepStrictEqual(otherStyles(made("frame", styles), undefined), [
			["aspect-ratio", "16/9"],
			["color", "red"],
			["margin-top", "12px"],
		])
		// a text's color has its own field
		assert.deepStrictEqual(names(made("text", styles)), ["aspect-ratio", "margin-top"])
	})

	it("count one whose field is not shown as the layer is now", () => {
		const gap = { "row-gap": "8px", left: "4px", "grid-column-end": "span 2" }
		assert.deepStrictEqual(names(made("frame", gap)), ["grid-column-end", "left", "row-gap"])
		const grid = { ...gap, display: "grid", position: "absolute" }
		assert.deepStrictEqual(names(made("frame", grid), made("frame", { display: "grid" })), [])
		assert.deepStrictEqual(names(made("frame", grid)), ["grid-column-end"])
	})

	it("leave out what the canvas sets by itself, until it does something of its own", () => {
		assert.deepStrictEqual(names(made("frame", { position: "relative" })), [])
		const moved = { position: "relative", top: "4px" }
		assert.deepStrictEqual(names(made("frame", moved)), ["position", "top"])
		const row = made("frame", { display: "flex" })
		const fixed = { width: "80px", "flex-shrink": "0" }
		assert.deepStrictEqual(names(made("frame", fixed), row), [])
		assert.deepStrictEqual(names(made("frame", fixed)), ["flex-shrink"])
		assert.deepStrictEqual(names(made("frame", { "flex-shrink": "0" }), row), ["flex-shrink"])
	})

	it("leave out what keeps a layer to its frame, while the panel shows it", () => {
		const middle = { position: "absolute", left: "50%", translate: "-50%", bottom: "4px" }
		assert.deepStrictEqual(names(made("frame", middle)), [])
		// a far edge its own size overrides, and a move of its own, are shown as they are
		const both = { position: "absolute", left: "1px", right: "2px", width: "9px", translate: "3px" }
		assert.deepStrictEqual(names(made("frame", both)), ["right", "translate"])
	})

	it("are told from a table that names only styles the board keeps", () => {
		for (const prop of OWNERS.flatMap(({ props }) => props)) {
			assert.isTrue(PROPERTIES.has(prop), prop)
		}
	})

	it("take a line of CSS, a shorthand as what it stands for, and one refused by itself", () => {
		assert.deepStrictEqual(typedStyles("margin-top: 12px; z-index: 2"), [
			["margin-top", "12px"],
			["z-index", "2"],
		])
		assert.strictEqual(typedStyles("margin: 4px").length, 4)
		assert.deepStrictEqual(typedStyles("z-index: 2; position: sticky"), [["position", "sticky"]])
	})
})
