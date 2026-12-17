import { assert, it } from "vitest"
import { lockedOn } from "../src/design/Unlock.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// What unlocking the whole page frees: every locked layer on it, inside frames too, and no other page's.

const layer = (id: string, more: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	page: null,
	parent: null,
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
	...more,
})

it("lists the locked layers of the page, those in frames too, and not a deleted or another page's", () => {
	const layers = [
		layer("top", { page: "p", locked: true }),
		layer("inner", { parent: "top", place: "a" }),
		layer("deep", { parent: "inner", locked: true }),
		layer("gone", { parent: "top", place: "b", locked: true, deleted: true }),
		layer("free", { page: "p", place: "m" }),
		layer("elsewhere", { page: "q", locked: true }),
	]
	assert.deepStrictEqual(lockedOn(layers, "p"), ["top", "deep"])
	assert.deepStrictEqual(lockedOn(layers, "q"), ["elsewhere"])
})
