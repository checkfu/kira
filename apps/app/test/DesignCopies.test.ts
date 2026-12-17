import { assert, describe, it } from "vitest"
import { after, copiedTo, copiesOf, duplicatesOf, heldIn } from "../src/design/Copies.ts"
import { comingOf } from "../src/design/DesignPageRead.ts"
import type { Layer } from "../src/design/StageTypes.ts"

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
	opening: false,
	master: null,
	around: false,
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
	it("keeps the parts of a text drawn differently", () => {
		const runs = [{ from: 0, to: 2, styles: { "font-weight": "700" } }]
		const bold = layer("bold", { kind: "text", content: "Words", runs })
		const [change] = copiesOf([bold], [{ layer: bold, spot: after([bold], bold) }], "c").changes
		assert.deepInclude(change ?? {}, { content: "Words", runs })
	})

	it("holds copies of what is in it, not what was deleted, and is a plain frame", () => {
		const spot = { home: { page: "p" }, place: "k", styles: { left: "8px" } }
		const { changes, made } = copiesOf(all, [{ layer: card, spot }], "copy")
		assert.deepStrictEqual(made, ["copy-0"])
		assert.deepStrictEqual(
			comingOf(changes).map(({ id, parent, content, component, opening, styles }) => ({
				id,
				parent,
				content,
				component,
				opening,
				styles,
			})),
			[
				{
					id: "copy-0",
					parent: null,
					content: "",
					component: false,
					opening: false,
					styles: { color: "red", left: "8px" },
				},
				{
					id: "copy-1",
					parent: "copy-0",
					content: "Words",
					component: false,
					opening: false,
					styles: {},
				},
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

describe("a duplicate of layers", () => {
	const placed = layer("placed", {
		page: "p",
		place: "a",
		styles: { position: "absolute", left: "20px", top: "30px" },
	})
	const flowing = layer("flowing", { kind: "text", parent: "box", place: "b", content: "One" })
	const next = layer("next", { kind: "text", parent: "box", place: "d", content: "Two" })
	const box = layer("box", { page: "p", place: "b", styles: { display: "flex" } })
	const sorted = layer("sorted", {
		page: "p",
		place: "c",
		locked: true,
		styles: { left: "5px", top: "5px" },
	})
	const every = [placed, box, flowing, next, sorted]

	it("lands a layer placed by offsets ten pixels down and to the right", () => {
		const { changes } = duplicatesOf(every, [placed], "copy")
		const [copy] = comingOf(changes)
		assert.deepStrictEqual(copy?.styles, { position: "absolute", left: "30px", top: "40px" })
	})

	it("puts a layer in its frame's flow straight after the one it copies, in its place", () => {
		const { changes } = duplicatesOf(every, [flowing], "copy")
		const [copy] = comingOf(changes)
		assert.strictEqual(copy?.parent, "box")
		assert.isTrue((copy?.place ?? "") > flowing.place && (copy?.place ?? "") < next.place)
		assert.deepStrictEqual(copy?.styles, {})
	})

	it("leaves a locked layer's copy where it stands", () => {
		const { changes } = duplicatesOf(every, [sorted], "copy")
		assert.deepStrictEqual(comingOf(changes)[0]?.styles, { left: "5px", top: "5px" })
	})
})
