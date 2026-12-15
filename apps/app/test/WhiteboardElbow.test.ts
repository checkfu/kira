import { assert, describe, it } from "vitest"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { connectorLine } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// An elbow between two shapes: square at each corner, clear of both, however they lie.

const box = (id: string, x: number, y: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w: 120,
	h: 80,
	...more,
})

const elbow = (more: Partial<Shape> = {}): Shape => ({
	id: "e",
	kind: "arrow",
	name: "Arrow",
	parent: null,
	x: 0,
	y: 0,
	w: 1,
	h: 1,
	from: { x: 60, y: 40, shape: "a" },
	to: { x: 0, y: 0, shape: "b" },
	route: "elbow",
	...more,
})

const way = (...shapes: ReadonlyArray<Shape>) => {
	const arrow = shapes.find((each) => each.id === "e")
	return arrow === undefined ? [] : connectorLine(indexScene(shapes), arrow)
}

/** Whether each run is level or upright, and none of them goes into either box. */
const clean = (points: ReturnType<typeof way>, boxes: ReadonlyArray<Shape>) =>
	points.slice(1).every((q, i) => {
		const p = points[i] ?? q
		const square = Math.abs(p.x - q.x) < 0.02 || Math.abs(p.y - q.y) < 0.02
		const [left, right] = [Math.min(p.x, q.x), Math.max(p.x, q.x)]
		const [top, bottom] = [Math.min(p.y, q.y), Math.max(p.y, q.y)]
		return (
			square &&
			boxes.every(
				(b) =>
					right <= b.x + 0.02 ||
					left >= b.x + b.w - 0.02 ||
					bottom <= b.y + 0.02 ||
					top >= b.y + b.h - 0.02,
			)
		)
	})

const holds = [undefined, [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] as const

const path = (more: Partial<Shape>) =>
	sceneToSvg([box("a", 0, 0), box("b", 300, 0), elbow({ roughness: 0, ...more })], {
		sketch: false,
		background: null,
	})?.svg ?? ""

describe("an elbow between two shapes", () => {
	it("is square and clear of both wherever they lie, and whichever sides it is on", () => {
		const a = box("a", 0, 0)
		const bad: Array<string> = []
		for (let x = -400; x <= 400; x += 50) {
			for (let y = -300; y <= 300; y += 50) {
				// two boxes over one another have no way between them
				if (Math.abs(x) < 130 && Math.abs(y) < 90) {
					continue
				}
				const b = box("b", x, y)
				for (const from of holds) {
					for (const to of holds) {
						const hold = (shape: string, fixed: (typeof holds)[number]) => ({
							x: 0,
							y: 0,
							shape,
							...(fixed !== undefined && { fixed, mode: "orbit" as const }),
						})
						const points = way(a, b, elbow({ from: hold("a", from), to: hold("b", to) }))
						if (!clean(points, [a, b])) {
							bad.push(`${x},${y} ${String(from)} ${String(to)}`)
						}
					}
				}
			}
		}
		assert.deepStrictEqual(bad, [])
	})

	// SEEN by a tester (KIR-416): a third box moved into the way was crossed straight through, and
	// the route stayed through it after the second box moved
	it("goes round a third shape that is in its way, and again when a shape moves", () => {
		const a = box("a", 0, 0)
		const b = box("b", 400, 0)
		const arrow = elbow({ to: { x: 0, y: 0, shape: "b" } })
		const third = box("c", 200, 0)
		const through = way(a, b, arrow)
		// nothing in the way: the two shapes alone, straight across
		assert.isTrue(clean(through, [a, b]))
		// a third box in the way: the same elbow goes round it, square, and clear of all three
		const round = way(a, b, third, arrow)
		assert.isTrue(clean(round, [a, b, third]), JSON.stringify(round))
		assert.isAbove(round.length, through.length)
		// the second box moved: the route is made again, and is clear of the third too
		const moved = box("b", 400, 240)
		const again = way(a, moved, third, arrow)
		assert.isTrue(clean(again, [a, moved, third]), JSON.stringify(again))
		// a box off to one side is no obstacle: the way is the one with nothing there
		const aside = box("c", 200, 400)
		assert.deepStrictEqual(way(a, b, aside, arrow), through)
		// a frame that holds the shapes is not in the way of the elbow between them
		const frame = box("f", -50, -50, { kind: "frame", w: 700, h: 300 })
		assert.deepStrictEqual(way(a, b, frame, arrow), through)
	})

	it("stays square and quick on a crowded board", () => {
		// a board of shapes on a grid, with an arrow between two of them: only the nearest are gone round
		const crowd: Array<Shape> = []
		for (let row = 0; row < 8; row++) {
			for (let column = 0; column < 8; column++) {
				crowd.push(box(`s${row}-${column}`, column * 210, row * 140))
			}
		}
		const started = performance.now()
		const joins: ReadonlyArray<readonly [string, string]> = [
			["s0-0", "s0-7"],
			["s0-0", "s7-7"],
			["s3-1", "s4-6"],
			["s7-0", "s0-3"],
		]
		for (const [from, to] of joins) {
			const line = elbow({ from: { x: 0, y: 0, shape: from }, to: { x: 0, y: 0, shape: to } })
			const points = way(...crowd, line)
			assert.isAbove(points.length, 1, `${from} to ${to}`)
			const square = points.slice(1).every((q, i) => {
				const p = points[i] ?? q
				return Math.abs(p.x - q.x) < 0.02 || Math.abs(p.y - q.y) < 0.02
			})
			assert.isTrue(square, `${from} to ${to}: ${JSON.stringify(points)}`)
			if (
				clean(
					points,
					crowd.filter((each) => each.id !== from && each.id !== to),
				)
			) {
				clear += 1
			}
		}
		assert.isBelow(performance.now() - started, 1500)
	})

	it("keeps a run its person moved where they put it, whatever is in the way", () => {
		const a = box("a", 0, 0)
		const b = box("b", 400, 0)
		const third = box("c", 200, 0)
		// the turns are the arrow's own: its points, relative to its place
		const own = elbow({
			x: 0,
			y: 0,
			points: [
				[180, 40],
				[180, 40],
			],
		})
		const first = way(a, b, own)
		assert.deepStrictEqual(way(a, b, third, own), first)
	})

	it("goes straight across, turns halfway, or goes round, with no more corners than it needs", () => {
		const a = box("a", 0, 0)
		const corners = (b: Shape, more: Partial<Shape> = {}) =>
			way(a, b, elbow(more)).map((p) => [Math.round(p.x), Math.round(p.y)])
		assert.deepStrictEqual(corners(box("b", 300, 200)), [
			[126, 40],
			[210, 40],
			[210, 240],
			[294, 240],
		])
		// beside it but half over it: down from one, not across both
		assert.deepStrictEqual(corners(box("b", 100, 200)), [
			[60, 86],
			[60, 140],
			[160, 140],
			[160, 194],
		])
		// from the side that faces away: out, and round the top or the bottom with the room kept
		const away = corners(box("b", 300, 0), {
			from: { x: 0, y: 40, shape: "a", fixed: [0, 0.5], mode: "orbit" },
		})
		assert.deepStrictEqual(away[1], [-40, 40])
		assert.strictEqual(Math.abs((away[2]?.[1] ?? 0) - 40), 80)
	})

	it("meets a turned shape at its side as drawn", () => {
		const a = box("a", 0, 0, { rotation: 90 })
		// turned a quarter it is 80 wide: its right side is at 100
		assert.strictEqual(Math.round(way(a, box("b", 300, 0), elbow())[0]?.x ?? 0), 106)
	})

	it("leaves its shape straight out to an end in the open", () => {
		const points = way(box("a", 0, 0), elbow({ to: { x: 300, y: 200 } }))
		assert.deepStrictEqual(
			points.map((p) => [Math.round(p.x), Math.round(p.y)]),
			[
				[126, 40],
				[210, 40],
				[210, 200],
				[300, 200],
			],
		)
	})

	it("is one run where it goes straight, with a head seen through too", () => {
		assert.include(path({}), 'd="M126 40 L294 40"')
		assert.match(path({ endHead: "triangle-outline" }), /d="M126 40 L2[78][\d.]+ 40"/u)
	})

	it("is round at its corners, in a picture too", () => {
		const shapes = [box("a", 0, 0), box("b", 300, 200), elbow({ roughness: 0 })]
		const svg = sceneToSvg(shapes, { sketch: false, background: null })?.svg ?? ""
		assert.include(svg, "M126 40 L194 40 Q210 40 210 56 L210 224 Q210 240 226 240 L294 240")
	})
})
