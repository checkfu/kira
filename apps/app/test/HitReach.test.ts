import { assert, describe, it } from "vitest"
import { HIT, HIT_COARSE, aim, handleAt } from "../src/ui/uicontext/components/canvas/Hit.ts"
import type { Aim, AimInput } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// How far a press reaches is the same number of screen pixels at every zoom: a thin line is
// picked a little short of HIT away, and not a little past it, whether the board is seen from
// far off or close.

const line: Shape = {
	id: "l",
	kind: "line",
	name: "Line",
	parent: null,
	x: 100,
	y: 100,
	w: 400,
	h: 0,
	from: { x: 100, y: 100 },
	to: { x: 500, y: 100 },
	route: "straight",
}

const input = (fine: boolean): AimInput => ({
	tool: "select",
	fine,
	selection: [],
	scope: null,
	deep: false,
	sketch: true,
	edit: true,
	double: false,
	shift: false,
	handles: null,
})

const pickedAt = (zoom: number, off: number, fine: boolean): Aim["_tag"] => {
	const index = indexScene(settle([line]))
	// the line's middle on the screen, and a press `off` screen pixels below it
	return aim(index, { x: 0, y: 0, zoom }, { x: 300 * zoom, y: 100 * zoom + off }, input(fine))._tag
}

describe("how far a press reaches", () => {
	for (const zoom of [0.1, 0.25, 0.5, 1, 2, 4]) {
		it(`is HIT screen pixels for a mouse and HIT_COARSE for a finger, at zoom ${zoom}`, () => {
			assert.strictEqual(pickedAt(zoom, HIT - 1, true), "Shape", "a mouse just inside")
			assert.strictEqual(pickedAt(zoom, HIT + 2, true), "Canvas", "a mouse just outside")
			assert.strictEqual(pickedAt(zoom, HIT_COARSE - 1, false), "Shape", "a finger just inside")
			assert.strictEqual(pickedAt(zoom, HIT_COARSE + 2, false), "Canvas", "a finger just outside")
		})
	}
})

describe("the handles of a small box", () => {
	const camera = { x: 0, y: 0, zoom: 0.25 }
	// 24 world pixels at a quarter zoom: 6 on the screen, every point of it within a corner's reach
	const small = { x: 400, y: 400, w: 24, h: 24 }
	const options = { resizable: true, rotatable: true, reach: HIT }

	it("give way to a move on the box itself, at every point of it", () => {
		for (const [x, y] of [
			[100.5, 100.5],
			[103, 103],
			[105.5, 105.5],
			[100.5, 105.5],
		] as const) {
			assert.isNull(handleAt(camera, small, 0, { x, y }, options), `at ${x},${y}`)
		}
	})

	it("are still taken from just outside a corner", () => {
		assert.strictEqual(handleAt(camera, small, 0, { x: 98, y: 98 }, options), "nw")
		assert.strictEqual(handleAt(camera, small, 0, { x: 108, y: 108 }, options), "se")
	})

	it("keep a large box's corners as they were, inside and out", () => {
		const large = { x: 400, y: 400, w: 400, h: 400 }
		assert.strictEqual(handleAt(camera, large, 0, { x: 102, y: 102 }, options), "nw")
		assert.strictEqual(handleAt(camera, large, 0, { x: 98, y: 98 }, options), "nw")
	})
})

describe("the ends of a short line", () => {
	const handles = (a: number, b: number) => ({
		box: null,
		link: null,
		spacing: [],
		line: {
			points: [],
			mids: [],
			ends: [
				{ x: 100, y: 100 },
				{ x: 100 + a, y: 100 + b },
			] as const,
			span: Math.max(a, b),
		},
	})
	const press = (ends: ReturnType<typeof handles>, x: number) =>
		aim(
			indexScene(settle([line])),
			{ x: 0, y: 0, zoom: 1 },
			{ x, y: 100 },
			{ ...input(true), handles: ends },
		)._tag

	it("give way to a move on the line, which 6 pixels long is all end", () => {
		assert.strictEqual(press(handles(6, 0), 101.5), "Shape")
	})

	it("are taken as they were on a line long enough to have them", () => {
		assert.strictEqual(press(handles(200, 0), 101.5), "Handle")
	})
})
