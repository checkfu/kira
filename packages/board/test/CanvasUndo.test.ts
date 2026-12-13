import { assert, describe, it } from "vitest"
import { apply, applyAll, empty, loadsNothing } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { undoneOver, undoOps } from "../src/CanvasUndo.ts"

// RevertNeverBreaksTheCanvas: an edit undone over any later edits leaves a canvas the engine
// would have let be, and an edit undone with nothing after it puts the canvas back as it was.

/** A small seeded random source, so a failure can be run again. */
const randomFrom = (seed: number) => {
	let state = seed
	return (below: number) => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
		return state % below
	}
}

const IDS = ["a", "b", "c", "d", "e", "f"]
const PLACES = ["b", "f", "k", "p", "t"]

/** One op that may or may not apply: the engine decides, as it does for any caller. */
const anOp = (pick: (below: number) => number, step: number): Op => {
	const layer = IDS[pick(IDS.length)] ?? "a"
	const other = IDS[pick(IDS.length)] ?? "b"
	const place = PLACES[pick(PLACES.length)] ?? "k"
	const id = `r${step}`
	switch (pick(7)) {
		case 0:
			return {
				id,
				_tag: "AddLayer",
				layer,
				kind: pick(3) === 0 ? "text" : "frame",
				home: pick(2) === 0 ? { page: "p" } : { parent: other },
				place,
			}
		case 1:
			return {
				id,
				_tag: "MoveLayer",
				layer,
				home: pick(2) === 0 ? { page: "p" } : { parent: other },
				place,
			}
		case 2:
			return { id, _tag: "SetLayer", layer, slot: "deleted", value: pick(2) === 0 ? "1" : "" }
		case 3:
			return { id, _tag: "SetLayer", layer, slot: "component", value: pick(2) === 0 ? "1" : "" }
		case 4:
			return { id, _tag: "SetLayer", layer, slot: "master", value: pick(2) === 0 ? other : "" }
		case 5:
			return { id, _tag: "SetLayer", layer, slot: "name", value: `n${pick(3)}` }
		default:
			return {
				id,
				_tag: "SetStyle",
				layer,
				prop: "color",
				value: pick(3) === 0 ? null : (["red", "blue"][pick(2)] ?? "red"),
			}
	}
}

const run = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((held, op) => apply(held, op).canvas, canvas)

/** What the engine never lets be: checked on every canvas an undo makes. */
const assertWhole = (canvas: Canvas, seed: number) => {
	for (const layer of canvas.layers.values()) {
		if (layer.parent === null) {
			assert.isTrue(canvas.pages.has(layer.page ?? ""), `seed ${seed}: ${layer.id} on no page`)
			assert.strictEqual(layer.kind, "frame", `seed ${seed}: ${layer.id} top but not a frame`)
		} else {
			const parent = canvas.layers.get(layer.parent)
			assert.strictEqual(parent?.kind, "frame", `seed ${seed}: ${layer.id} in no frame`)
		}
		// no layer is inside itself
		const seen = new Set<string>()
		let at: string | null = layer.id
		while (at !== null) {
			assert.isFalse(seen.has(at), `seed ${seed}: ${layer.id} is inside itself`)
			seen.add(at)
			at = canvas.layers.get(at)?.parent ?? null
		}
		// an instance names a layer the canvas has: its component may have gone since, as it may
		if (layer.master !== null) {
			assert.isTrue(
				canvas.layers.has(layer.master),
				`seed ${seed}: ${layer.id} is an instance of nothing`,
			)
		}
	}
}

const start = applyAll(empty, [
	{ id: "page", _tag: "AddPage", page: "p", name: "Page", place: "k" },
]).canvas

describe("an edit of a canvas undone over later edits", () => {
	it("never leaves a canvas the engine would refuse", () => {
		for (let seed = 1; seed <= 300; seed += 1) {
			const pick = randomFrom(seed)
			let step = 0
			const next = (count: number) =>
				Array.from({ length: count }, () => {
					step += 1
					return anOp(pick, step)
				})
			const was = run(start, next(12))
			const now = run(was, next(1 + pick(4)))
			const current = run(now, next(pick(6)))
			assertWhole(current, -seed)
			const done = undoneOver(was, now, current, `u${seed}:`, loadsNothing)
			assertWhole(done.canvas, seed)
		}
	})

	it("with nothing after it, puts back every part it moved", () => {
		for (let seed = 1; seed <= 300; seed += 1) {
			const pick = randomFrom(seed)
			let step = 0
			const next = (count: number) =>
				Array.from({ length: count }, () => {
					step += 1
					return anOp(pick, step)
				})
			const was = run(start, next(12))
			const now = run(was, next(1 + pick(4)))
			const back = undoneOver(was, now, now, `u${seed}:`, loadsNothing).canvas
			// a layer the edit made is taken away; every other is as it was
			for (const layer of back.layers.values()) {
				const before = was.layers.get(layer.id)
				if (before === undefined) {
					assert.isTrue(layer.deleted, `seed ${seed}: ${layer.id} made by the edit stays`)
					continue
				}
				const { styles, ...rest } = layer
				const { styles: wasStyles, ...wasRest } = before
				assert.deepStrictEqual(rest, wasRest, `seed ${seed}: ${layer.id}`)
				assert.deepStrictEqual([...styles], [...wasStyles], `seed ${seed}: ${layer.id} styles`)
			}
		}
	})

	it("is nothing for an edit that moved nothing", () => {
		assert.deepStrictEqual(undoOps(start, start, "u"), [])
	})
})

describe("an undo over a layer someone took away since", () => {
	const made = run(start, [
		{ id: "m1", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "k" },
		{
			id: "m2",
			_tag: "AddLayer",
			layer: "words",
			kind: "text",
			home: { parent: "card" },
			place: "k",
		},
	])

	it("puts nothing back on it, and says it left it, so a redo there is refused, not done unseen", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
		])
		// the person's step taken back, then the text taken away by someone else
		const current = run(now, [
			{ id: "o1", _tag: "SetLayer", layer: "words", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, current, "u:", loadsNothing)
		assert.strictEqual(done.putBack, 0)
		assert.strictEqual(done.leftAlone, 1)
		assert.strictEqual(done.canvas, current)
	})

	it("counts a layer whose frame was taken away as away too", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
		])
		const current = run(now, [
			{ id: "o1", _tag: "SetLayer", layer: "card", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, current, "u:", loadsNothing)
		assert.strictEqual(done.putBack, 0)
		assert.strictEqual(done.leftAlone, 1)
	})

	it("still brings back a layer its own edit took away, with what it set on it", () => {
		const now = run(made, [
			{ id: "e1", _tag: "SetStyle", layer: "words", prop: "color", value: "red" },
			{ id: "e2", _tag: "SetLayer", layer: "words", slot: "deleted", value: "1" },
		])
		const done = undoneOver(made, now, now, "u:", loadsNothing)
		assert.strictEqual(done.leftAlone, 0)
		assert.isFalse(done.canvas.layers.get("words")?.deleted)
		assert.isUndefined(done.canvas.layers.get("words")?.styles.get("color"))
	})
})
