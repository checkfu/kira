import { assert, describe, it } from "vitest"
import { mixedAcross } from "../src/design/MixedAcross.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// What the panel shows of several layers picked: what they share, and "Mixed" for what differs.

const layer = (id: string, styles: Record<string, string>): Layer => ({
	id,
	kind: "frame",
	around: false,
	page: "p",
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
	textStyle: null,
	link: null,
	styles,
})
const shown = (styles: Record<string, string>) => ({
	layer: layer("a", styles),
	mixed: new Set<string>(),
})

describe("what the panel shows of several layers picked", () => {
	it("is the one layer as it is, when only one is picked", () => {
		const one = shown({ left: "10px" })
		assert.strictEqual(mixedAcross(one, []), one)
	})

	it("keeps what every layer holds the same, and calls what differs mixed", () => {
		const across = mixedAcross(shown({ left: "10px", top: "5px", width: "40px" }), [
			layer("b", { left: "10px", top: "9px", width: "40px" }),
			layer("c", { left: "10px", top: "5px", width: "40px" }),
		])
		assert.deepStrictEqual(across.layer.styles, { left: "10px", width: "40px" })
		assert.deepStrictEqual([...across.mixed], ["top"])
	})

	it("calls a property mixed when only some of the layers hold it", () => {
		const first = mixedAcross(shown({}), [layer("b", { opacity: "0.5" })])
		assert.deepStrictEqual([...first.mixed], ["opacity"])
		const second = mixedAcross(shown({ opacity: "0.5" }), [layer("b", {})])
		assert.deepStrictEqual([...second.mixed], ["opacity"])
		assert.deepStrictEqual(second.layer.styles, {})
	})

	it("keeps a property none of them hold unset, and the first layer's own words", () => {
		const across = mixedAcross(shown({ left: "1px" }), [layer("b", { left: "1px" })])
		assert.deepStrictEqual([...across.mixed], [])
		assert.strictEqual(across.layer.id, "a")
	})
})
