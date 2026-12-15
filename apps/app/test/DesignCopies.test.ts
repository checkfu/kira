import { assert, describe, it } from "vitest"
import { after, copiedTo, copiesOf, heldIn } from "../src/design/Copies.ts"
import { comingOf } from "../src/design/DesignPageRead.ts"
import type { Layer } from "../src/design/Stage.ts"

// Copies made by carrying layers with alt held: what each holds, and where each goes.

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
	master: null,
	textStyle: null,
	link: null,
	styles: {},
	...more,
})

const card = layer("card", { page: "p", component: true, styles: { color: "red" } })
const text = layer("text", { kind: "text", parent: "card", place: "m", content: "Words" })
const gone = layer("gone", { parent: "card", place: "n", deleted: true })
const other = layer("other", { page: "p", place: "p" })
const instance = layer("use", {
	parent: "other",
	place: "i",
	master: "card",
	content: '{"text":"Mine"}',
	hidden: true,
})
const all = [card, text, gone, other, instance]

describe("a copy of a layer", () => {
	it("holds copies of what is in it, not what was deleted, and is a plain frame", () => {
		const spot = { home: { page: "p" }, place: "k", styles: { left: "8px" } }
		const { changes, made } = copiesOf(all, [{ layer: card, spot }], "copy")
		assert.deepStrictEqual(made, ["copy-0"])
		assert.deepStrictEqual(
			comingOf(changes).map(({ id, parent, content, component, styles }) => ({
				id,
				parent,
				content,
				component,
				styles,
			})),
			[
				{
					id: "copy-0",
					parent: null,
					content: "",
					component: false,
					styles: { color: "red", left: "8px" },
				},
				{ id: "copy-1", parent: "copy-0", content: "Words", component: false, styles: {} },
			],
		)
	})

	it("is an instance of the same component when it is of an instance, with its words", () => {
		const { changes } = copiesOf(all, [{ layer: instance, spot: after(all, instance) }], "copy")
		const [one, ...rest] = comingOf(changes)
		assert.deepStrictEqual(rest, [])
		assert.deepInclude(one, {
			master: "card",
			content: '{"text":"Mine"}',
			hidden: true,
			parent: "other",
		})
	})

	it("goes where the layer would be moved, and straight after it when let go over itself", () => {
		const beside = after(all, card)
		assert.isTrue(beside.place > card.place && beside.place < other.place)
		assert.deepStrictEqual(copiedTo(all, card, "card", "before"), beside)
		// over what is in it is over it
		assert.deepStrictEqual(copiedTo(all, card, "text", "inside"), beside)
		// before another: between the one that stays and that one
		const before = copiedTo(all, card, "other", "before")
		assert.isDefined(before)
		assert.isTrue((before?.place ?? "") > card.place && (before?.place ?? "") < other.place)
		assert.deepStrictEqual(copiedTo(all, text, "other", "inside")?.home, { parent: "other" })
	})

	it("comes with the frame it is in when both are carried", () => {
		assert.isTrue(heldIn(all, text, [{ layer: "card" }, { layer: "text" }]))
		assert.isFalse(heldIn(all, card, [{ layer: "card" }, { layer: "text" }]))
	})
})
