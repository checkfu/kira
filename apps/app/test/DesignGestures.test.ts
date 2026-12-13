import { assert, describe, it } from "vitest"
import { gesturedBy } from "../src/design/Layers.ts"
import type { Layer } from "../src/design/Stage.ts"

// While someone else drags a layer, the others draw it as they drag it; nothing is kept.

const card: Layer = {
	id: "card",
	kind: "frame",
	page: "p",
	parent: null,
	place: "i",
	name: "Card",
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	master: null,
	textStyle: null,
	link: null,
	styles: { width: "100px", color: "red" },
}

describe("a layer someone else is dragging", () => {
	it("is drawn with what they drag it to, over what it holds", () => {
		const drawn = gesturedBy([{ layer: "card", styles: { width: "240px" } }])(card)
		assert.deepStrictEqual(drawn.styles, { width: "240px", color: "red" })
		assert.deepStrictEqual(card.styles, { width: "100px", color: "red" })
	})

	it("is drawn as it is when nobody drags it", () => {
		assert.strictEqual(gesturedBy([{ layer: "other", styles: { width: "1px" } }])(card), card)
		assert.strictEqual(gesturedBy([])(card), card)
	})
})
