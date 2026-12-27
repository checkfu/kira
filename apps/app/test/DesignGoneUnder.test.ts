import { assert, describe, it } from "vitest"
import { goneUnder } from "../src/design/GoneUnder.ts"
import { ungrouped } from "../src/design/Layers.ts"
import type { Layer } from "../src/design/StageTypes.ts"

const layer = (id: string, parent: string | null, fields: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	page: parent === null ? "p" : null,
	parent,
	place: "i",
	name: id,
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	textStyle: null,
	link: null,
	styles: {},
	...fields,
})

const names = (gone: ReturnType<typeof goneUnder>) => gone.map(({ id }) => id)

describe("the layers deleted under someone's changes", () => {
	const before = [layer("page", null), layer("card", "page"), layer("words", "card")]
	const moved = { _tag: "SetStyle", layer: "words", prop: "left", value: "1px" } as const

	it("are the outermost gone, once, for work on it or anywhere in it", () => {
		const drawn = {
			_tag: "AddLayer",
			layer: "new",
			kind: "frame",
			home: { parent: "card" },
			place: "i",
		} as const
		// the board still names what is inside a layer that is gone
		assert.deepStrictEqual(names(goneUnder([moved, drawn], before, ["page", "words", "new"])), [
			"card",
		])
		assert.deepStrictEqual(names(goneUnder([moved], before, ["words"])), ["page"])
	})

	it("does not offer to recover the frame just ungrouped", () => {
		assert.deepStrictEqual(goneUnder(ungrouped(before, "page"), before, ["card", "words"]), [])
	})

	it("are none where all of it stands, or where the change is the delete itself", () => {
		assert.deepStrictEqual(goneUnder([moved], before, ["page", "card", "words"]), [])
		assert.deepStrictEqual(
			goneUnder([{ _tag: "SetLayer", layer: "words", slot: "deleted", value: "1" }], before, [
				"page",
				"card",
			]),
			[],
		)
	})
})
