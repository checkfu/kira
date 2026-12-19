import { assert, describe, it } from "vitest"
import { boundsOf, combined, pathOfRings, ringsOfPath, roundedBox } from "../src/design/PathOps.ts"
import type { Ring } from "../src/design/PathOps.ts"
import { combining } from "../src/design/Combine.ts"
import type { Combining } from "../src/design/Combine.ts"
import type { Spot } from "../src/design/Flow.ts"
import type { Layer } from "../src/design/StageTypes.ts"

const square = (x: number, y: number, size: number): Ring => [
	{ x, y },
	{ x: x + size, y },
	{ x: x + size, y: y + size },
	{ x, y: y + size },
]

const signed = (ring: Ring) =>
	ring.reduce((sum, p, i) => {
		const q = ring[(i + 1) % ring.length] ?? p
		return sum + p.x * q.y - q.x * p.y
	}, 0) / 2

/** The area the nonzero rule fills, for rings that wind the filled side one way and holes the other. */
const area = (rings: ReadonlyArray<Ring>) =>
	Math.abs(rings.reduce((sum, ring) => sum + signed(ring), 0))

const close = (actual: number, expected: number, within = 1e-6) =>
	assert.isAtMost(Math.abs(actual - expected), within, `${actual} is not ${expected}`)

describe("boolean operations on shapes", () => {
	const a = [square(0, 0, 10)]
	const b = [square(5, 5, 10)]

	it("unions two overlapping squares into one outline", () => {
		const rings = combined([a, b], "union")
		assert.lengthOf(rings, 1)
		close(area(rings), 175)
		assert.lengthOf(rings[0] ?? [], 8)
	})

	it("intersects them into the part both cover", () => {
		const rings = combined([a, b], "intersect")
		close(area(rings), 25)
		assert.deepStrictEqual(boundsOf(rings), { x: 5, y: 5, width: 5, height: 5 })
	})

	it("subtracts every later shape from the first", () => {
		close(area(combined([a, b], "subtract")), 75)
		close(area(combined([b, a], "subtract")), 75)
		assert.deepStrictEqual(boundsOf(combined([a, b], "subtract")), {
			x: 0,
			y: 0,
			width: 10,
			height: 10,
		})
	})

	it("excludes the part covered an even number of times", () => {
		close(area(combined([a, b], "exclude")), 150)
	})

	it("leaves a hole that winds the other way, so the nonzero rule leaves it empty", () => {
		const rings = combined([[square(0, 0, 10)], [square(3, 3, 4)]], "subtract")
		assert.lengthOf(rings, 2)
		close(area(rings), 84)
		const [one, two] = rings.map(signed)
		assert.isTrue((one ?? 0) * (two ?? 0) < 0)
	})

	it("joins shapes that share an edge, and keeps an edge two shapes share once", () => {
		const side = combined([[square(0, 0, 10)], [square(10, 0, 10)]], "union")
		assert.lengthOf(side, 1)
		close(area(side), 200)
		assert.lengthOf(side[0] ?? [], 4)
		const same = combined([a, a], "union")
		assert.lengthOf(same, 1)
		close(area(same), 100)
	})

	it("finds nothing where shapes that do not meet are intersected", () => {
		assert.deepStrictEqual(combined([a, [square(20, 20, 5)]], "intersect"), [])
	})

	it("combines a shape whose ring winds the other way as the same shape", () => {
		const reversed = [square(5, 5, 10).toReversed()]
		close(area(combined([a, reversed], "union")), 175)
	})

	it("reads a path's moves, lines and curves, absolute or relative, and refuses arcs", () => {
		assert.deepStrictEqual(ringsOfPath("M0 0 L10 0 L10 10 Z"), [
			[
				{ x: 0, y: 0 },
				{ x: 10, y: 0 },
				{ x: 10, y: 10 },
			],
		])
		const relative = ringsOfPath("m2 2 h10 v10 h-10 z")
		close(area(relative ?? []), 100)
		const curved = ringsOfPath("M0 0 C0 10 10 10 10 0 Z") ?? []
		assert.isAbove(curved[0]?.length ?? 0, 10)
		assert.isUndefined(ringsOfPath("M0 0 A5 5 0 0 1 10 0 Z"))
		assert.isUndefined(ringsOfPath("M0 0 L10"))
	})

	it("outlines a box with every corner rounded all the way as an ellipse", () => {
		const half = { x: 50, y: 50 }
		const circle = roundedBox(100, 100, [half, half, half, half])
		close(area([circle]), Math.PI * 50 * 50, 50)
		close(
			area([
				roundedBox(100, 40, [
					{ x: 0, y: 0 },
					{ x: 0, y: 0 },
					{ x: 0, y: 0 },
					{ x: 0, y: 0 },
				]),
			]),
			4000,
		)
	})

	it("writes rings as a path, moved to its own corner", () => {
		assert.strictEqual(pathOfRings([square(5, 5, 10)], { x: 5, y: 5 }), "M0 0 L10 0 L10 10 L0 10 Z")
	})

	it("unions two circles into one outline as large as both less their overlap", () => {
		const half = { x: 50, y: 50 }
		const circle = (x: number) =>
			roundedBox(100, 100, [half, half, half, half]).map((p) => ({ x: p.x + x, y: p.y }))
		const rings = combined([[circle(0)], [circle(50)]], "union")
		assert.lengthOf(rings, 1)
		const r = 50
		const lens = 2 * r * r * Math.acos(0.5) - 25 * Math.sqrt(4 * r * r - 2500)
		close(area(rings), 2 * Math.PI * r * r - lens, 80)
	})
})

const layer = (id: string, place: string, more: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	page: "p",
	parent: "frame",
	place,
	name: id,
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	textStyle: null,
	link: null,
	styles: { position: "absolute", "background-color": "#ff0000" },
	...more,
})

const spot = (id: string, left: number, top: number, width = 10, height = 10): Spot => ({
	layer: id,
	left,
	top,
	width,
	height,
	wide: false,
	tall: false,
	slot: null,
})

describe("combining picked shapes into one drawing", () => {
	const layers = [
		layer("frame", "a", { parent: null, styles: {} }),
		layer("one", "a"),
		layer("two", "b", { styles: { position: "absolute", "background-color": "#00ff00" } }),
		layer("three", "c"),
	]
	const spots = [spot("one", 0, 0), spot("two", 5, 5)]

	it("adds one drawing where the shapes were, above the top one, with the bottom one's fill, and deletes the shapes", () => {
		const made = combining(layers, ["two", "one"], spots, "union", "new")
		assert.strictEqual(made._tag, "Combined")
		const changes = made._tag === "Combined" ? made.changes : []
		const [added, ...rest] = changes
		assert.deepInclude(added, {
			_tag: "AddLayer",
			layer: "new",
			kind: "vector",
			home: { parent: "frame" },
			name: "Union",
			styles: {
				position: "absolute",
				left: "0px",
				top: "0px",
				width: "15px",
				height: "15px",
				"flex-shrink": "0",
			},
		})
		const place = added?._tag === "AddLayer" ? added.place : ""
		assert.isTrue(place > "b" && place < "c")
		const content = added?._tag === "AddLayer" ? (added.content ?? "") : ""
		assert.include(content, 'viewBox="0 0 15 15" fill="#ff0000"')
		assert.include(content, 'd="M')
		close(area(ringsOfPath(/ d="([^"]*)"/u.exec(content)?.[1] ?? "") ?? []), 175)
		assert.deepStrictEqual(
			rest,
			["one", "two"].map((id) => ({ _tag: "SetLayer", layer: id, slot: "deleted", value: "1" })),
		)
	})

	it("reads an ellipse by its rounded corners and a drawing by its paths", () => {
		const half = "50%"
		const shapes = [
			layer("frame", "a", { parent: null, styles: {} }),
			layer("round", "a", {
				styles: {
					"border-top-left-radius": half,
					"border-top-right-radius": half,
					"border-bottom-right-radius": half,
					"border-bottom-left-radius": half,
				},
			}),
			layer("path", "b", {
				kind: "vector",
				content:
					'<svg viewBox="0 0 20 20" fill="none" stroke="#000"><path d="M0 0 L20 0 L20 20 L0 20 Z"/></svg>',
			}),
		]
		const made = combining(
			shapes,
			["round", "path"],
			[spot("round", 0, 0, 100, 100), spot("path", 50, 0, 50, 50)],
			"intersect",
			"new",
		)
		const added = made._tag === "Combined" ? made.changes[0] : undefined
		const content = added?._tag === "AddLayer" ? (added.content ?? "") : ""
		// a quarter of the circle, where the square covers it
		close(
			area(ringsOfPath(/ d="([^"]*)"/u.exec(content)?.[1] ?? "") ?? []),
			(Math.PI * 2500) / 4,
			20,
		)
	})

	it("says why when the picked layers can't be combined", () => {
		const why = (made: Combining) => (made._tag === "Refused" ? made.why : "combined")
		assert.strictEqual(why(combining(layers, ["one"], spots, "union", "new")), "fewer")
		assert.strictEqual(
			why(combining(layers, ["one", "three"], spots, "union", "new")),
			"unmeasured",
		)
		const text = layers.map((each) =>
			each.id === "two" ? { ...each, kind: "text" as const } : each,
		)
		assert.strictEqual(why(combining(text, ["one", "two"], spots, "union", "new")), "notShape")
		const turned = layers.map((each) =>
			each.id === "two" ? { ...each, styles: { ...each.styles, rotate: "45deg" } } : each,
		)
		assert.strictEqual(why(combining(turned, ["one", "two"], spots, "union", "new")), "turned")
		const apart = [spot("one", 0, 0), spot("two", 50, 50)]
		assert.strictEqual(why(combining(layers, ["one", "two"], apart, "intersect", "new")), "empty")
	})
})
