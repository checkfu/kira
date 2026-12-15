import { assert, describe, it } from "vitest"
import { hintOf } from "../src/ui/uicontext/components/canvas/Hints.ts"
import { connectorLine } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { elbowHandles } from "../src/ui/uicontext/components/canvas/LineEdit.ts"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { worked } from "./worked.ts"

// An elbow's runs, moved by hand: one dragged by its middle stays where it was put while the shapes
// move, every corner stays square, and a double press on its middle lets it go.

const box = (id: string, x: number, y: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w: 100,
	h: 100,
})
const elbow = (more: Partial<Shape> = {}): Shape => ({
	id: "e",
	kind: "arrow",
	name: "Arrow",
	parent: null,
	x: 50,
	y: 50,
	w: 400,
	h: 200,
	from: { x: 50, y: 50, shape: "a" },
	to: { x: 450, y: 250, shape: "b" },
	route: "elbow",
	...more,
})

type Made = ReturnType<typeof worked>
/** Two boxes, b right of a and lower: the way between goes across, down and across. */
const board = (b: readonly [number, number] = [400, 200], more: Partial<Shape> = {}) =>
	worked([box("a", 0, 0), box("b", ...b), elbow(more)], "select", ["e"])
const arrow = (made: Made) => {
	const shape = made.shapes().find((each) => each.id === "e")
	assert.isDefined(shape)
	return shape
}
const way = (made: Made) =>
	connectorLine(indexScene(made.shapes()), arrow(made)).map(
		(p) => [Math.round(p.x), Math.round(p.y)] as const,
	)
const square = (points: ReturnType<typeof way>) =>
	points.slice(1).every((q, i) => points[i]?.[0] === q[0] || points[i]?.[1] === q[1])
const middle = (made: Made, run: number) => {
	const at = elbowHandles(indexScene(made.shapes()), arrow(made)).find((each) => each.run === run)
	assert.isDefined(at)
	return [at.hold.x, at.hold.y] as const
}
/** Pulls the middle of a run by so much. */
const pulled = (made: Made, run: number, by: readonly [number, number]) => {
	const at = middle(made, run)
	made.pull(`mid-${run}`, at, [at[0] + by[0], at[1] + by[1]])
}
/** Puts a box somewhere else, as a drag of it does. */
const moved = (made: Made, id: string, by: readonly [number, number]) => {
	const shape = made.shapes().find((each) => each.id === id)
	assert.isDefined(shape)
	const at = [shape.x + 50, shape.y + 50] as const
	made.click(at, id)
	made.send({
		_tag: "PressedPointer",
		x: at[0],
		y: at[1],
		target: id,
		button: 0,
		clicks: 1,
		handle: null,
		label: false,
		shift: false,
		alt: false,
		mod: false,
	})
	for (const _ of [1, 2]) {
		made.send({
			_tag: "MovedPointer",
			x: at[0] + by[0],
			y: at[1] + by[1],
			target: id,
			pressed: true,
			shift: false,
			alt: false,
			mod: false,
		})
	}
	made.send({
		_tag: "ReleasedPointer",
		x: at[0] + by[0],
		y: at[1] + by[1],
		target: id,
		shift: false,
		alt: false,
		mod: false,
	})
}

describe("an elbow's run", () => {
	it("goes across with the pointer, and its neighbours grow to meet it", () => {
		const made = board()
		const before = way(made)
		assert.strictEqual(before.length, 4)
		pulled(made, 1, [60, 25])
		const after = way(made)
		assert.deepStrictEqual(
			after.map(([x]) => x),
			before.map(([x], i) => (i === 1 || i === 2 ? x + 60 : x)),
		)
		assert.deepStrictEqual(
			after.map(([, y]) => y),
			before.map(([, y]) => y),
		)
		assert.strictEqual(made.gesture()._tag, "Idle")
		made.undo()
		assert.deepStrictEqual(way(made), before)
	})

	it("stays where it was put while a shape moves, and every corner stays square", () => {
		const made = board()
		pulled(made, 1, [60, 0])
		const held = way(made)[1]?.[0]
		for (const by of [
			[0, 30],
			[0, 120],
			[-30, 0],
			[10, -90],
		] as const) {
			moved(made, "a", by)
			const now = way(made)
			assert.isTrue(square(now), JSON.stringify(now))
			assert.strictEqual(now.length, 4, JSON.stringify(now))
			assert.deepStrictEqual([now[1]?.[0], now[2]?.[0]], [held, held])
		}
		// and it still comes from the shape's side
		const a = made.shapes().find((each) => each.id === "a")
		assert.strictEqual(way(made)[0]?.[1], Math.round((a?.y ?? 0) + 50))
	})

	it("at an end leaves a short way out of its shape, and moves with the rest square", () => {
		const made = board()
		pulled(made, 0, [0, -120])
		const now = way(made)
		assert.isTrue(square(now), JSON.stringify(now))
		assert.strictEqual(now.length, 6)
		assert.deepStrictEqual([now[2]?.[1], now[3]?.[1]], [-70, -70])
		assert.strictEqual(now[0]?.[1], 50)
	})

	it("that is the whole way bends out and back", () => {
		const made = board([400, 0])
		assert.strictEqual(elbowHandles(indexScene(made.shapes()), arrow(made)).length, 1)
		pulled(made, 0, [0, 90])
		const now = way(made)
		assert.isTrue(square(now), JSON.stringify(now))
		assert.strictEqual(now.length, 6)
		assert.deepStrictEqual([now[2]?.[1], now[3]?.[1]], [140, 140])
		assert.deepStrictEqual([now[0]?.[1], now[5]?.[1]], [50, 50])
	})

	it("is let go by a double press on its middle, and the way finds itself again", () => {
		const made = board()
		const free = way(made)
		pulled(made, 1, [60, 0])
		made.doubled(middle(made, 1), null, undefined, "mid-1")
		assert.deepStrictEqual(way(made), free)
		assert.deepStrictEqual(arrow(made).points ?? [], [])
		assert.strictEqual(made.editing(), null)
	})

	it("let go at an end leaves one moved elsewhere where it is", () => {
		const made = board()
		pulled(made, 1, [60, 0])
		const held = way(made)
		pulled(made, 0, [0, -120])
		assert.strictEqual(way(made).length, 6)
		made.doubled(middle(made, 2), null, undefined, "mid-2")
		assert.deepStrictEqual(way(made), held)
	})

	it("out of either end is let go by the same press", () => {
		for (const run of [0, 2]) {
			const made = board()
			const free = way(made)
			pulled(made, run, [0, run === 0 ? -120 : 120])
			assert.strictEqual(way(made).length, 6)
			made.doubled(middle(made, 2), null, undefined, "mid-2")
			assert.deepStrictEqual(way(made), free)
		}
		const flat = board([400, 0])
		const free = way(flat)
		pulled(flat, 0, [0, 90])
		flat.doubled(middle(flat, 2), null, undefined, "mid-2")
		assert.deepStrictEqual(way(flat), free)
	})

	it("that was never moved is left where it is by a double press", () => {
		const made = board()
		pulled(made, 1, [60, 0])
		const held = way(made)
		made.doubled(middle(made, 0), null, undefined, "mid-0")
		assert.deepStrictEqual(way(made), held)
	})

	it("moves between two ends that are on no shape", () => {
		const made = worked([elbow({ from: { x: 50, y: 50 }, to: { x: 450, y: 250 } })], "select", [
			"e",
		])
		const before = way(made)
		pulled(made, 1, [60, 0])
		assert.deepStrictEqual(
			way(made).map(([x]) => x),
			[50, 310, 310, 450],
		)
		made.doubled(middle(made, 1), null, undefined, "mid-1")
		assert.deepStrictEqual(way(made), before)
	})

	it("is taken hold of beside the arrow's words, where they are on its middle", () => {
		const bare = board(),
			worded = board([400, 200], { text: "yes" })
		assert.notDeepEqual(middle(worded, 1), middle(bare, 1))
		assert.deepStrictEqual(middle(worded, 0), middle(bare, 0))
	})

	it("is as it was when its middle is only pressed", () => {
		const made = board()
		made.pull("mid-1", middle(made, 1), middle(made, 1))
		assert.isUndefined(arrow(made).points)
	})

	it("is not moved on a locked arrow", () => {
		const made = board([400, 200], { locked: true })
		const before = way(made)
		made.pull("mid-1", [250, 150], [320, 150])
		assert.deepStrictEqual(way(made), before)
	})

	it("is spoken of in the line under the tools while an elbow is picked", () => {
		const made = board()
		const words = (shapes: ReadonlyArray<Shape>) =>
			hintOf(
				{ tool: "select", shapes, selection: ["e"] },
				{ gesture: { _tag: "Idle" }, editing: null },
				true,
			)
		assert.strictEqual(words(made.shapes()), "Drag the middle of a run to move it")
		pulled(made, 1, [60, 0])
		assert.strictEqual(
			words(made.shapes()),
			"Drag the middle of a run to move it, or double-click it to let it go",
		)
	})
})
