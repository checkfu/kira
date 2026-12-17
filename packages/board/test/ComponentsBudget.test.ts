import { assert, describe, it } from "vitest"
import { applyAll, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { drawnOf } from "../src/Instances.ts"

// What an edit costs on the object's one thread: a part edit reads its path by key, the children
// index is built with push and no spread, and a move that carries a thousand instances stays
// linear in what the canvas holds. The ceilings here fail long before the quadratic past this
// had (one move of a frame of a thousand instances took 491 ms, five hundred part edits on a
// canvas of three thousand siblings took 11 s), and hold with room to spare.

const SIBLINGS = 3000
const INSTANCES = 1000
const EDITS = 500
/** Milliseconds one of these may take: a fraction of what the quadratic past this took. */
const BUDGET = 2000

const page: Op = { id: "p", _tag: "AddPage", page: "page-1", name: "Page 1", place: "5" }

/** A button that is a component, an instance of it, and a frame holding `count` plain layers. */
const withSiblings = (count: number): Canvas =>
	applyAll(empty, [
		page,
		{
			id: "b",
			_tag: "AddLayer",
			layer: "btn",
			kind: "frame",
			home: { page: "page-1" },
			place: "1",
		},
		{
			id: "bl",
			_tag: "AddLayer",
			layer: "btn-label",
			kind: "text",
			home: { parent: "btn" },
			place: "5",
			content: "Send",
		},
		{ id: "k", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
		{
			id: "u",
			_tag: "AddLayer",
			layer: "use",
			kind: "frame",
			home: { page: "page-1" },
			place: "3",
		},
		{ id: "m", _tag: "SetLayer", layer: "use", slot: "master", value: "btn" },
		{
			id: "f",
			_tag: "AddLayer",
			layer: "big",
			kind: "frame",
			home: { page: "page-1" },
			place: "5",
		},
		...Array.from({ length: count }, (_, at): Op => ({
			id: `s${at}`,
			_tag: "AddLayer",
			layer: `sib-${at}`,
			kind: "text",
			home: { parent: "big" },
			place: "a",
			content: "x",
		})),
	]).canvas

describe("what an edit on the object's thread costs", () => {
	it("keeps five hundred part edits small on a canvas of three thousand siblings", () => {
		const canvas = withSiblings(SIBLINGS)
		const edits: Array<Op> = Array.from({ length: EDITS }, (_, at): Op => ({
			id: `e${at}`,
			_tag: "SetPartStyle",
			layer: "use",
			part: "btn-label",
			prop: "color",
			value: at % 2 === 0 ? "#112233" : null,
		}))
		const began = performance.now()
		const done = applyAll(canvas, edits)
		const took = performance.now() - began
		assert.deepStrictEqual(
			done.outcomes,
			Array.from({ length: EDITS }, () => "applied"),
		)
		assert.isBelow(took, BUDGET, `the edits took ${Math.round(took)} ms`)
	})

	it("keeps a move that carries a thousand instances small", () => {
		const canvas = applyAll(empty, [
			page,
			{
				id: "b",
				_tag: "AddLayer",
				layer: "btn",
				kind: "frame",
				home: { page: "page-1" },
				place: "1",
			},
			{
				id: "bl",
				_tag: "AddLayer",
				layer: "btn-label",
				kind: "text",
				home: { parent: "btn" },
				place: "5",
				content: "Send",
			},
			{ id: "k", _tag: "SetLayer", layer: "btn", slot: "component", value: "1" },
			{
				id: "f",
				_tag: "AddLayer",
				layer: "holder",
				kind: "frame",
				home: { page: "page-1" },
				place: "3",
			},
			...Array.from({ length: INSTANCES }, (_, at): Op => ({
				id: `a${at}`,
				_tag: "AddLayer",
				layer: `use-${at}`,
				kind: "frame",
				home: { parent: "holder" },
				place: "a",
			})),
			...Array.from({ length: INSTANCES }, (_, at): Op => ({
				id: `m${at}`,
				_tag: "SetLayer",
				layer: `use-${at}`,
				slot: "master",
				value: "btn",
			})),
		]).canvas
		const began = performance.now()
		const done = applyAll(canvas, [
			{
				id: "mv",
				_tag: "MoveLayer",
				layer: "holder",
				home: { page: "page-1" },
				place: "7",
			},
		])
		const took = performance.now() - began
		assert.deepStrictEqual(done.outcomes, ["applied"])
		assert.isBelow(took, BUDGET, `the move took ${Math.round(took)} ms`)
	})

	it("reads one layer without drawing the whole canvas", () => {
		const canvas = withSiblings(SIBLINGS)
		const began = performance.now()
		const drawn = drawnOf(canvas, "use")
		const took = performance.now() - began
		// the instance and the layer it draws of its component: never the siblings
		assert.deepStrictEqual([...drawn.layers.keys()].toSorted(), ["use", "use~btn-label"])
		assert.isBelow(took, BUDGET, `the read took ${Math.round(took)} ms`)
	})
})
