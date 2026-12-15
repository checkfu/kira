import { assert, describe, it } from "vitest"
import { boardShapes } from "../src/ui/uicontext/components/canvas/BoardPaste.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { connectorLine, hitsShape } from "../src/ui/uicontext/components/canvas/Hit.ts"
import {
	applyChanges,
	boundsOf,
	connectorEnds,
	indexScene,
	moveChanges,
	runCommand,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { routePath } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import {
	boardStyle,
	nextRoute,
	styleRows,
} from "../src/ui/uicontext/components/whiteboard/style.ts"
import { keys, worked } from "./worked.ts"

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

	it("is round unless a person picks another type, and straight while it has no turns", () => {
		assert.strictEqual(boardStyle.route, "curved")
		const a = { x: 0, y: 0 }
		const b = { x: 100, y: 80 }
		assert.deepStrictEqual(routePath(a, b, "curved"), routePath(a, b, "straight"))
	})
})

describe("the Arrow tool's key", () => {
	it("pressed again, goes through sharp, round and elbow", () => {
		assert.deepStrictEqual(nextRoute("straight"), "curved")
		assert.deepStrictEqual(nextRoute("curved"), "elbow")
		assert.deepStrictEqual(nextRoute("elbow"), "straight")
	})

	it("is asked for again by the canvas while the tool is picked", () => {
		const made = worked([], "arrow", [])
		assert.deepStrictEqual(made.events("a"), [{ _tag: "RequestedTool", tool: "arrow" }])
	})
})

/** The places a line on the board runs through. */
const run = (shapes: ReadonlyArray<Shape>, line: Shape) =>
	connectorLine(indexScene(shapes), line).map((p) => [r(p.x), r(p.y)])

describe("a line put down point by point", () => {
	it("has each place pressed, and Enter ends it as one step", () => {
		const made = worked([], "arrow", [])
		made.click([100, 100])
		made.click([200, 100])
		made.click([200, 300])
		assert.deepStrictEqual(made.shapes(), [])
		made.press("Enter")
		const arrow = made.first()
		assert.strictEqual(arrow.kind, "arrow")
		assert.deepStrictEqual(run(made.shapes(), arrow), [
			[100, 100],
			[200, 100],
			[200, 300],
		])
		// the head follows the last run, which goes down
		const { before } = routePath({ x: 100, y: 100 }, { x: 200, y: 300 }, "straight", [
			{ x: 200, y: 100 },
		])
		assert.deepStrictEqual(before, { x: 200, y: 100 })
		made.undo()
		assert.deepStrictEqual(made.shapes(), [])
	})

	it("ends with Escape, and with a press within 8px of its last place", () => {
		const escaped = worked([], "line", [])
		escaped.click([100, 100])
		escaped.click([200, 100])
		escaped.press("Escape")
		assert.deepStrictEqual(run(escaped.shapes(), escaped.first()), [
			[100, 100],
			[200, 100],
		])
		const pressed = worked([], "line", [])
		pressed.click([100, 100])
		pressed.click([200, 100])
		pressed.click([200, 200])
		pressed.click([205, 205])
		assert.deepStrictEqual(run(pressed.shapes(), pressed.first()), [
			[100, 100],
			[200, 100],
			[200, 200],
		])
	})

	it("leaves nothing when only its start was pressed", () => {
		const made = worked([], "line", [])
		made.click([100, 100])
		made.press("Escape")
		assert.deepStrictEqual(made.shapes(), [])
		assert.strictEqual(made.gesture()._tag, "Idle")
	})

	it("keeps to steps of 15 degrees with Shift", () => {
		const made = worked([], "line", [])
		made.click([100, 100])
		made.click([200, 124], null, { ...keys, shift: true })
		made.press("Enter")
		const [, end] = run(made.shapes(), made.first())
		assert.deepStrictEqual(end, [199, 127])
	})

	it("ends by itself when an arrow reaches a shape, and that end stays on it", () => {
		const box = shape("a", "rect", 300, 300)
		const made = worked([box], "arrow", [])
		made.click([100, 100])
		made.click([350, 100])
		made.click([350, 350], "a")
		const arrow = made.shapes().find((each) => each.kind === "arrow")
		if (arrow === undefined) {
			throw new Error("no arrow")
		}
		assert.strictEqual(arrow.to?.shape, "a")
		assert.deepStrictEqual(run(made.shapes(), arrow), [
			[100, 100],
			[350, 100],
			[350, 294],
		])
		// the shape carried down: that end goes with it, and nothing else of the arrow
		const moved = applyChanges(made.shapes(), [moveChanges(made.shapes(), ["a"], 0, 100)])
		assert.deepStrictEqual(run(moved, arrow), [
			[100, 100],
			[350, 100],
			[350, 394],
		])
	})

	// SEEN: an arrow dragged by its middle, both ends on shapes, stayed where it was, saved another
	// x, and took one undo with nothing to see.
	it("stays when it is dragged and both its ends are on shapes that do not go with it", () => {
		const boxes = [shape("a", "rect", 0, 0), shape("b", "rect", 400, 300)]
		const held: Shape = {
			...shape("l", "arrow", 100, 50),
			from: { x: 100, y: 50, shape: "a", fixed: [1, 0.5] },
			to: { x: 400, y: 350, shape: "b", fixed: [0, 0.5] },
		}
		const idsMoved = (line: Shape, ids: ReadonlyArray<string>) => {
			const change = moveChanges([...boxes, line], ids, 90, 0)
			return change._tag === "Patch" ? change.patches.map(({ id }) => id) : []
		}
		assert.deepStrictEqual(idsMoved(held, ["l"]), [])
		assert.deepStrictEqual(idsMoved({ ...held, route: "elbow" }, ["l"]), [])
		// with a shape it is on, with an end in the open, or with a bend of its own, it has where to go
		assert.deepStrictEqual(idsMoved(held, ["a", "l"]), ["a", "l"])
		assert.deepStrictEqual(idsMoved({ ...held, to: { x: 400, y: 350 } }, ["l"]), ["l"])
		assert.deepStrictEqual(idsMoved({ ...held, points: [[150, 0]] }, ["l"]), ["l"])
		// nor is an end held by a shape that is gone
		assert.deepStrictEqual(idsMoved({ ...held, to: { x: 400, y: 350, shape: "gone" } }, ["l"]), [
			"l",
		])
	})

	it("has only its two ends when it is an elbow", () => {
		const made = worked([], "arrow", [], { route: "elbow" })
		made.click([100, 100])
		made.click([300, 200])
		assert.deepStrictEqual(
			[made.first().from, made.first().to],
			[
				{ x: 100, y: 100 },
				{ x: 300, y: 200 },
			],
		)
		assert.isUndefined(made.first().points)
	})
})

const ring = () => {
	const made = worked([], "line", [], { fill: "#A5D8FF" })
	made.click([100, 100])
	made.click([300, 100])
	made.click([300, 300])
	made.click([112, 110])
	return made
}

describe("a line closed on its start", () => {
	it("closes within 20px of it, and is filled with the background's color", () => {
		const made = ring()
		const line = made.first()
		assert.deepStrictEqual(line.to, { x: 100, y: 100 })
		assert.deepStrictEqual(
			line.fills?.map((fill) => fill.color),
			["#A5D8FF"],
		)
		const index = indexScene(made.shapes())
		assert.isTrue(hitsShape(index, line, { x: 250, y: 150 }, 4))
		assert.isFalse(hitsShape(index, line, { x: 150, y: 250 }, 4))
		const svg = sceneToSvg([line], { sketch: true, background: null })?.svg ?? ""
		assert.include(svg, 'fill="rgb(165 216 255 / 1)"')
	})

	it("offers the background, as an open line does not", () => {
		const line = ring().first()
		assert.isTrue(styleRows("select", [line]).background)
		assert.isFalse(styleRows("select", [{ ...line, to: { x: 110, y: 300 } }]).background)
	})
})

describe("a line that turns", () => {
	const line: Shape = {
		...shape("l", "line", 100, 100),
		w: 200,
		h: 100,
		from: { x: 100, y: 100 },
		to: { x: 300, y: 100 },
		points: [[50, 100]],
		route: "straight",
	}

	it("keeps its turns where they are when one end is moved", () => {
		const made = worked([line], "select", ["l"])
		made.pull("end-from", [100, 100], [50, 40])
		assert.deepStrictEqual(run(made.shapes(), made.first()), [
			[50, 40],
			[150, 200],
			[300, 100],
		])
	})

	it("moves, sizes and turns over whole", () => {
		const moved = applyChanges([line], [moveChanges([line], ["l"], 10, 20)])
		const flipped = applyChanges([line], runCommand([line], ["l"], "flip-x", String).changes)
		assert.deepStrictEqual(
			[moved, flipped].map((shapes) => run(shapes, shapes[0] ?? line)),
			[
				[
					[110, 120],
					[160, 220],
					[310, 120],
				],
				[
					[300, 100],
					[250, 200],
					[100, 100],
				],
			],
		)
	})

	it("bends through its turns when it is curved, inside its box", () => {
		const curved: Shape = { ...line, route: "curved" }
		const index = indexScene([curved])
		const places = connectorLine(index, curved)
		assert.isTrue(places.some((p) => r(p.x) === 150 && r(p.y) === 200))
		const around = boundsOf(index, curved)
		for (const p of places) {
			assert.isAtMost(p.y, around.y + around.h)
		}
		// found under the pointer on the bend, not on the straight line between two of its places
		assert.isTrue(hitsShape(index, curved, { x: 150, y: 200 }, 2))
		const [first, turn] = [places[0], places.find((p) => r(p.x) === 150)]
		const between = {
			x: ((first?.x ?? 0) + (turn?.x ?? 0)) / 2,
			y: ((first?.y ?? 0) + (turn?.y ?? 0)) / 2,
		}
		assert.isFalse(hitsShape(index, curved, between, 1))
		// its words sit on the line itself
		const { mid } = routePath({ x: 100, y: 100 }, { x: 300, y: 100 }, "curved", [
			{ x: 150, y: 200 },
		])
		assert.isTrue(hitsShape(index, curved, mid, 1))
	})
})

describe("a line copied from another whiteboard", () => {
	it("keeps its turns", () => {
		const text = JSON.stringify({
			type: "board/clipboard",
			elements: [
				{
					id: "x",
					type: "arrow",
					x: 100,
					y: 100,
					width: 100,
					height: 50,
					points: [
						[0, 0],
						[100, -20],
						[100, 50],
					],
				},
			],
		})
		const shapes = boardShapes(text) ?? []
		assert.deepStrictEqual(
			shapes.map((each) => run(shapes, each)),
			[
				[
					[100, 100],
					[200, 80],
					[200, 150],
				],
			],
		)
	})
})
