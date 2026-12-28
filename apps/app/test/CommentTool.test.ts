import { assert, describe, it } from "vitest"
import { boxPlace, commentAt, commentingAt, placeLeft, spotAt } from "../src/design/CommentTool.ts"
import { Mode } from "../src/design/Mode.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { threadsShown } from "../src/thread/Finding.ts"
import { layerOf } from "./layers.ts"

const layer = (id: string, kind: Layer["kind"], name: string) => layerOf(id, { kind, name })
const page = { id: "p", name: "Page 1" }
const camera = { x: 100, y: 50, zoom: 2 }

const on = (under: Layer | undefined) => commentAt({ x: 40, y: 20, layer: under }, page, camera)

describe("the comment tool", () => {
	it("is about the layer clicked, or about a point on a frame's empty part and on the page", () => {
		const title = on(layer("t", "text", "Title"))
		assert.deepStrictEqual(title, { layer: "t", quote: "Title", page: "p", x: 120, y: 60 })
		assert.deepStrictEqual(on(layer("f", "frame", "Card")), {
			...title,
			layer: null,
			quote: "Card",
		})
		assert.deepStrictEqual(on(undefined), { ...title, layer: null, quote: "Page 1" })
		assert.isFalse("item" in spotAt(on(undefined), []))
		assert.strictEqual(spotAt(title, [layer("t", "text", "Title")]).item, "t")
	})

	it("opens its box beside the place, and whole within the stage at its far corner", () => {
		const view = { width: 800, height: 600 }
		assert.deepStrictEqual(boxPlace({ x: 120, y: 60 }, camera, view).pin, { x: 40, y: 20 })
		const far = boxPlace({ x: 495, y: 345 }, camera, view)
		assert.isAtMost(far.left + 300, 800)
		assert.isBelow(far.top, 590 - 100)
	})

	it("keeps the tool in hand once a place is let go", () => {
		const at = commentAt({ x: 0, y: 0, layer: undefined }, page, camera)
		assert.deepStrictEqual(commentingAt(Mode.Commenting({ at })), at)
		assert.deepStrictEqual(placeLeft(Mode.Commenting({ at })), Mode.Commenting({ at: null }))
		assert.deepStrictEqual(placeLeft(Mode.Idle()), Mode.Idle())
	})
})

type Said = Parameters<typeof threadsShown>[0][number]
const said = (id: string, body: string, more: Partial<Said> = {}): Said => ({
	id,
	parent: null,
	body,
	archived: false,
	resolved: false,
	spot: null,
	...more,
})

describe("the comments shown", () => {
	const all = [
		said("a", "Too small", { spot: { quote: "Title" } }),
		said("b", "Wrong blue", { resolved: true }),
		said("c", "Agreed on the footer", { parent: "a" }),
	]
	const ids = (...asked: [Parameters<typeof threadsShown>[1], string]) =>
		threadsShown(all, ...asked).map((each) => each.id)

	it("matches Greek prefixes in replies and quotes", () => {
		const question = said("a", "Question")
		const quoted = said("b", "Another", { spot: { quote: "ΚΟΣΜΟΣ" } })
		assert.deepStrictEqual(
			threadsShown([question, quoted, said("c", "ΚΟΣΜΟΣ", { parent: "a" })], "open", "ΚΟΣ"),
			[question, quoted],
		)
	})

	it("are those open, those settled, or all, found by a message, a reply or the words quoted", () => {
		assert.deepStrictEqual(ids("open", ""), ["a"])
		assert.deepStrictEqual(ids("resolved", ""), ["b"])
		assert.deepStrictEqual(ids("all", ""), ["a", "b"])
		assert.deepStrictEqual(ids("all", "FOOTER"), ["a"])
		assert.deepStrictEqual(ids("all", "title"), ["a"])
		assert.deepStrictEqual(ids("open", "blue"), [])
	})
})
