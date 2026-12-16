import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { layerHtml, pageHtml } from "../src/CanvasHtml.ts"
import { canvasOf, versionText } from "../src/CanvasStore.ts"
import { FIRST_PAGE, LayerTold } from "../src/Designs.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A reader meets a kind of layer it was not made to know: a page from before a deploy, or a server
// rolled back after one. It keeps the layer as it is, draws it as a box that says so, and writes it
// back unchanged, so a kind added later is safe the day it is added.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

const told = {
	id: "glow",
	kind: "hologram",
	page: null,
	parent: "card",
	place: "i",
	name: "Glow",
	content: '{"depth":3}',
	deleted: false,
	hidden: false,
	locked: false,
	styles: { width: "200px" },
}

/** A design with a card, and in it a layer that a newer server left with a kind this reader has no word for. */
const withNewKind = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(10), "c")
	made.designs.change(
		"f",
		[
			{
				id: "a",
				_tag: "AddLayer",
				layer: "card",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "i",
			},
			{
				id: "b",
				_tag: "AddLayer",
				layer: "glow",
				kind: "text",
				home: { parent: "card" },
				place: "i",
				content: "x",
			},
		],
		ada(11),
		"k1",
	)
	sql.run(
		"UPDATE design_layers SET kind = ?, content = ? WHERE file = ? AND layer = ?",
		"hologram",
		told.content,
		"f",
		"glow",
	)
	return { made, sql }
}

describe("a layer of a kind this reader does not know", () => {
	it("is told to a page as it is, and is no failure to read the design", () => {
		const read = Schema.decodeSync(LayerTold)(told)
		assert.strictEqual(read.kind, "hologram")
		assert.strictEqual(read.content, told.content)
	})

	it("is read from the board's rows with the rest of the design, kept as it is", () => {
		const { made, sql } = withNewKind()
		const canvas = canvasOf(sql, "f")
		assert.strictEqual(canvas.layers.get("glow")?.kind, "hologram")
		assert.strictEqual(canvas.layers.get("glow")?.content, told.content)
		assert.strictEqual(canvas.layers.get("card")?.kind, "frame")
		// the design is read whole, for a page, with the layer in it
		const read = made.designs.edit("f", 0, [], ada(20))
		assert.deepStrictEqual(
			read.layers.map((each) => [each.id, each.kind]),
			[
				["card", "frame"],
				["glow", "hologram"],
			],
		)
	})

	it("is written back unchanged when the design is kept as a version, and read again", () => {
		const { made, sql } = withNewKind()
		const canvas = canvasOf(sql, "f")
		assert.include(versionText(canvas), '"kind":"hologram"')
		// an edit to the layer's looks keeps its kind and its words
		made.designs.change(
			"f",
			[{ id: "c", _tag: "SetStyle", layer: "glow", prop: "width", value: "300px" }],
			ada(30),
			"k2",
		)
		const after = canvasOf(sql, "f").layers.get("glow")
		assert.strictEqual(after?.kind, "hologram")
		assert.strictEqual(after?.content, told.content)
		assert.strictEqual(after?.styles.get("width"), "300px")
	})
})

describe("what the engine does with it", () => {
	const first: ReadonlyArray<Op> = [
		{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
		{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "i" },
	]
	const base: Canvas = first.reduce((canvas: Canvas, op) => apply(canvas, op).canvas, empty)

	it("still refuses to add one: what cannot be understood is not made", () => {
		const added = apply(base, {
			id: "3",
			_tag: "AddLayer",
			layer: "glow",
			kind: "hologram",
			home: { parent: "card" },
			place: "i",
		})
		assert.strictEqual(added.outcome, "BadKind")
	})

	it("writes it out as HTML that says its kind, and its page as a box that does not break the rest", () => {
		const canvas: Canvas = {
			...base,
			layers: new Map([
				...base.layers,
				[
					"glow",
					{
						...base.layers.get("card")!,
						id: "glow",
						kind: "hologram",
						parent: "card",
						page: null,
						name: "Glow",
						content: '{"depth":3}',
						styles: new Map([["width", "200px"]]),
					},
				],
			]),
		}
		const glow = canvas.layers.get("glow")
		if (glow === undefined) {
			throw new Error("the layer is not there")
		}
		assert.include(layerHtml(canvas, glow), 'data-kind="hologram"')
		assert.include(pageHtml(canvas, "p"), 'data-layer="glow"')
		// and a version of the canvas keeps it, whole
		assert.include(versionText(canvas), '"kind":"hologram"')
	})
})
