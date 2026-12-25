import { assert, describe, it } from "vitest"
import { center, rotatePoint } from "../src/SketchGeometry.ts"
import type { Point } from "../src/SketchGeometry.ts"
import { keptInPlace, keptOnMove } from "../src/SketchPlace.ts"
import { connectorRoute } from "../src/SketchConnectors.ts"
import type { Shape } from "../src/SketchConnectors.ts"
import {
	keptUnder,
	seen,
	seenUnder,
	turned,
	turnIn,
	turnOver,
	unturned,
} from "../src/SketchTurn.ts"

/** The same numbers every run, spread over what a board holds. */
const dice = (seed: number) => {
	let at = seed
	return (from: number, to: number) => {
		at = (at * 16_807) % 2_147_483_647
		return from + (at / 2_147_483_647) * (to - from)
	}
}

const near = (a: Point, b: Point, why: string) => {
	assert.closeTo(a.x, b.x, 1e-4, why)
	assert.closeTo(a.y, b.y, 1e-4, why)
}

/** Three shapes one in another, each turned, and a fourth inside them all. */
const nested = (roll: (from: number, to: number) => number): ReadonlyArray<Shape> =>
	["a", "b", "c", "d"].map((id, i, all) => ({
		id,
		kind: i === 3 ? "rect" : "group",
		parent: all[i - 1] ?? null,
		x: roll(-900, 900),
		y: roll(-900, 900),
		w: roll(1, 700),
		h: roll(1, 700),
		rotation: roll(-360, 360),
	}))

const byIdOf = (shapes: ReadonlyArray<Shape>) => ({ byId: new Map(shapes.map((s) => [s.id, s])) })

/** Where a place in `d` is drawn, a turn at a time from the inside out, as the page's nested elements do. */
const drawn = (shapes: ReadonlyArray<Shape>, p: Point, own: boolean): Point =>
	shapes
		.filter((s) => own || s.id !== "d")
		.toReversed()
		.reduce((at, s) => rotatePoint(at, center(s), s.rotation ?? 0), p)

describe("where a shape in turned shapes is seen", () => {
	it("is where it is drawn, three turns deep, and there and back is the same place", () => {
		const roll = dice(7)
		for (let n = 0; n < 300; n += 1) {
			const shapes = nested(roll)
			const index = byIdOf(shapes)
			const d = shapes[3]
			assert.isDefined(d)
			const over = turnOver(index, d)
			const p = { x: roll(-900, 900), y: roll(-900, 900) }
			near(turned(over, p), drawn(shapes, p, false), "a place")
			near(unturned(over, turned(over, p)), p, "there and back")
			const as = seen(index, d)
			for (const corner of [
				{ x: 0, y: 0 },
				{ x: 1, y: 0 },
				{ x: 1, y: 1 },
			]) {
				const at = (s: Shape) => ({ x: s.x + corner.x * s.w, y: s.y + corner.y * s.h })
				near(
					rotatePoint(at(as), center(as), as.rotation ?? 0),
					drawn(shapes, at(d), true),
					"a corner",
				)
			}
			const back = keptUnder(over, seenUnder(over, d))
			near(back, d, "the box")
			near(
				rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, back.rotation ?? 0),
				rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, d.rotation ?? 0),
				"the turn",
			)
		}
	})

	it("is what is kept where nothing above is turned", () => {
		const shapes = nested(dice(3)).map((s) => (s.id === "d" ? s : { ...s, rotation: 0 }))
		const index = byIdOf(shapes)
		const d = shapes[3]
		assert.isDefined(d)
		assert.isNull(turnOver(index, d))
		assert.strictEqual(seen(index, d), d)
	})

	it("ends when shapes are in each other in a ring", () => {
		const ring = nested(dice(5)).map((s) => (s.id === "a" ? { ...s, parent: "c" } : s))
		assert.isNotNull(turnIn(byIdOf(ring), "c"))
	})

	it("stays when what a shape is in is taken away, with all the shape holds and a line's bends", () => {
		const roll = dice(11)
		for (let n = 0; n < 100; n += 1) {
			const [a, b, c, d] = nested(roll)
			assert.isDefined(a)
			assert.isDefined(b)
			assert.isDefined(c)
			assert.isDefined(d)
			const line: Shape = {
				id: "l",
				kind: "arrow",
				parent: "b",
				x: 10,
				y: 20,
				w: 100,
				h: 80,
				from: { x: 10, y: 20 },
				to: { x: 110, y: 40 },
				points: [
					[30, 80],
					[60, 0],
				],
			}
			const shapes = [a, b, c, d, line]
			const over = turnIn(byIdOf(shapes), "b")
			const patches = new Map(
				[...keptInPlace(c, [d], over, null), ...keptInPlace(line, [], over, null)].map(
					({ id, patch }) => [id, patch],
				),
			)
			const after = shapes.map((s): Shape => ({
				...s,
				...patches.get(s.id),
				parent: s.id === "c" || s.id === "l" ? null : (s.parent ?? null),
			}))
			const was = byIdOf(shapes)
			const now = byIdOf(after)
			for (const id of ["c", "d"]) {
				const before = was.byId.get(id)
				const next = now.byId.get(id)
				assert.isDefined(before)
				assert.isDefined(next)
				near(seen(now, next), seen(was, before), id)
			}
			const moved = now.byId.get("l")
			assert.isDefined(moved)
			const old = connectorRoute(was, line)
			const next = connectorRoute(now, moved)
			near(next.a, turned(over, old.a), "one end")
			near(next.b, turned(over, old.b), "the other end")
			next.via?.forEach((p, i) =>
				near(p, turned(over, old.via?.[i] ?? { x: Number.NaN, y: Number.NaN }), "a bend"),
			)
			assert.strictEqual(next.via?.length, 2)
		}
	})

	it("stays for one inside another when both go, whichever is named first", () => {
		const roll = dice(23)
		for (let n = 0; n < 60; n += 1) {
			const shapes = nested(roll)
			const target: Shape = { ...nested(roll)[0], id: "t", kind: "frame", x: 5, y: 9, w: 80, h: 60 }
			const was = byIdOf([...shapes, target])
			for (const ids of [
				["b", "d"],
				["d", "b"],
			]) {
				const kept = keptOnMove(was.byId, ids, "t")
				const now = byIdOf(
					[...was.byId.values()].map((s) => ({
						...s,
						...kept.get(s.id),
						parent: ids.includes(s.id) ? "t" : s.parent,
					})),
				)
				for (const id of ["b", "c", "d"]) {
					const before = was.byId.get(id)
					const after = now.byId.get(id)
					assert.isDefined(before)
					assert.isDefined(after)
					near(seen(now, after), seen(was, before), `${id} of ${ids.join(" then ")}`)
				}
			}
		}
	})
})
