import { assert, describe, it } from "vitest"
import { connectorEnds, indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { boardStyle } from "../src/ui/uicontext/components/whiteboard/style.ts"

// An arrow tied to two shapes: where its ends sit, read as numbers. Each end leaves its shape on the
// line between the two shapes' middles, a 6px gap off the outline, and moves when a shape moves.

const shape = (id: string, kind: Shape["kind"], x: number, y: number): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x,
	y,
	w: 100,
	h: 100,
})

const r = (n: number) => Math.round(n * 100) / 100

const ends = (from: Shape, to: Shape) => {
	const arrow: Shape = {
		...shape("arrow", "arrow", 0, 0),
		from: { x: 0, y: 0, shape: from.id },
		to: { x: 0, y: 0, shape: to.id },
		route: "straight",
	}
	const [a, b] = connectorEnds(indexScene([from, to, arrow]), arrow)
	return [r(a.x), r(a.y), r(b.x), r(b.y)]
}

describe("an arrow tied to two shapes", () => {
	// from a box at (0, 0), 100 square, to a shape 100 square at `at`: the ends as [x1, y1, x2, y2]
	const table: ReadonlyArray<
		readonly [string, Shape["kind"], readonly [number, number], ReadonlyArray<number>]
	> = [
		["beside", "rect", [300, 0], [106, 50, 294, 50]],
		["below", "rect", [0, 300], [50, 106, 50, 294]],
		["across a corner", "rect", [300, 300], [106, 106, 294, 294]],
		["above and beside", "rect", [300, -200], [106, 12.67, 294, -112.67]],
		["to an ellipse beside", "ellipse", [300, 0], [106, 50, 294, 50]],
		["to a diamond below", "diamond", [0, 300], [50, 106, 50, 294]],
	]

	for (const [name, kind, at, expected] of table) {
		it(`meets each shape on the line between them: ${name}`, () => {
			assert.deepStrictEqual(
				ends(shape("a", "rect", 0, 0), shape("b", kind, at[0], at[1])),
				expected,
			)
		})
	}

	it("re-aims both ends when a shape moves, and stays straight", () => {
		const b = shape("b", "rect", 300, 0)
		assert.deepStrictEqual(ends(shape("a", "rect", 0, 0), b), [106, 50, 294, 50])
		// the first box carried 200 down: both ends turn to face each other again
		assert.deepStrictEqual(ends(shape("a", "rect", 0, 200), b), [106, 212.67, 294, 87.33])
	})

	it("is drawn straight unless a person picks another route", () => {
		assert.strictEqual(boardStyle.route, "straight")
	})
})
