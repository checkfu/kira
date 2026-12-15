import { assert, describe, it } from "vitest"
import { allFolded, foldable, foldToggled, openedTo } from "../src/design/Folds.ts"
import { layoutOf } from "../src/design/LayoutIcon.ts"
import type { Layer } from "../src/design/Stage.ts"

const layer = (id: string, parent: string | null, deleted = false) =>
	({ id, parent, deleted }) as unknown as Layer
const layers = [
	layer("screen", null),
	layer("card", "screen"),
	layer("title", "card"),
	layer("empty", "screen"),
	layer("gone", "empty", true),
]

describe("the layers folded away in the list", () => {
	it("are those of a frame with layers in it, all of them folded and opened at once", () => {
		assert.deepStrictEqual(foldable(layers), ["screen", "card"])
		assert.deepStrictEqual(allFolded(["card"], layers), ["screen", "card"])
		assert.deepStrictEqual(allFolded(["screen", "card"], layers), [])
		assert.deepStrictEqual(foldToggled(foldToggled([], "card"), "card"), [])
	})

	it("are opened for a layer to be seen, which may itself stay folded", () => {
		assert.deepStrictEqual(openedTo(["screen", "card", "other"], layers, "title"), ["other"])
		assert.deepStrictEqual(openedTo(["screen", "card"], layers, "card"), ["card"])
		const folded = ["card"]
		assert.strictEqual(openedTo(folded, layers, "empty"), folded)
		assert.strictEqual(openedTo(folded, layers, "unknown"), folded)
	})
})

describe("a frame's icon in the list", () => {
	it("is how it lays out what is in it", () => {
		assert.strictEqual(layoutOf({ display: "flex" }), "row")
		assert.strictEqual(layoutOf({ display: "flex", "flex-direction": "column-reverse" }), "column")
		assert.strictEqual(layoutOf({ display: "grid" }), "grid")
		assert.strictEqual(layoutOf({}), "free")
	})
})
