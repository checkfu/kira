import { center, rotatePoint } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { seen } from "@kira/board/SketchTurn"
import { assert, describe, it } from "vitest"
import {
	canvasState,
	copyShapes,
	pasteCanvas,
} from "../src/ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { hitsShape } from "../src/ui/uicontext/components/canvas/Hit.ts"
import {
	alignChanges,
	applyChanges,
	boundsOf,
	connectorEnds,
	indexScene,
	onBoard,
	reparent,
	runCommand,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasViewportMessage,
	handlesShown,
	reduce,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// A shape in something turned: it is picked, moved, sized and pictured where it is drawn.

/** The same numbers every run. */
const dice = (seed: number) => {
	let at = seed
	return (from: number, to: number) => {
		at = (at * 16_807) % 2_147_483_647
		return from + (at / 2_147_483_647) * (to - from)
	}
}

const shape = (id: string, kind: Shape["kind"], rest: Partial<Shape>): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 100,
	...rest,
})

/** A rectangle in three turned frames, one in another. */
const nested = (roll: (from: number, to: number) => number): ReadonlyArray<Shape> =>
	["a", "b", "c", "d"].map((id, i, all) =>
		shape(id, i === 3 ? "rect" : "frame", {
			parent: all[i - 1] ?? null,
			x: Math.round(roll(-200, 200)),
			y: Math.round(roll(-200, 200)),
			w: Math.round(roll(40, 300)),
			h: Math.round(roll(40, 300)),
			rotation: Math.round(roll(-180, 180)),
			fills: [{ id: "f", color: "#112233" }],
		}),
	)

const cornersOf = (s: Shape): ReadonlyArray<Point> =>
	[
		{ x: s.x, y: s.y },
		{ x: s.x + s.w, y: s.y },
		{ x: s.x + s.w, y: s.y + s.h },
		{ x: s.x, y: s.y + s.h },
	].map((p) => rotatePoint(p, center(s), s.rotation ?? 0))

/** How far inside four corners a place is; below nothing outside them. */
const depth = (corners: ReadonlyArray<Point>, p: Point) =>
	Math.min(
		...corners.map((a, i) => {
			const b = corners[(i + 1) % corners.length] ?? a
			return (
				((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)
			)
		}),
	)

/** Where a picture draws the one `rect` filled so: its corners through every turn and move it is written in. */
const pictured = (svg: string, fill: string): ReadonlyArray<Point> => {
	const open: Array<string> = []
	for (const [tag, name = "", rest = ""] of svg.matchAll(/<(\/?[a-zA-Z]+)([^>]*)>/gu)) {
		if (name === "/g") {
			open.pop()
		} else if (name === "g") {
			open.push(rest)
		} else if (name === "rect" && tag.includes(`fill="${fill}"`)) {
			const field = (key: string) =>
				Number(new RegExp(`\\s${key}="([^"]+)"`, "u").exec(rest)?.[1] ?? 0)
			const [x, y, w, h] = [field("x"), field("y"), field("width"), field("height")]
			return [
				{ x, y },
				{ x: x + w, y },
				{ x: x + w, y: y + h },
				{ x, y: y + h },
			].map((corner) =>
				[...open, rest].toReversed().reduce(
					(at, each) =>
						[...each.matchAll(/(rotate|translate)\(([^)]+)\)/gu)]
							.toReversed()
							.reduce((p, [, what, by = ""]) => {
								const [one = 0, two = 0, three = 0] = by.split(/[ ,]+/u).map(Number)
								return what === "rotate"
									? rotatePoint(p, { x: two, y: three }, one)
									: { x: p.x + one, y: p.y + two }
							}, at),
					corner,
				),
			)
		}
	}
	return []
}

const near = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>, far: number, why: string) => {
	assert.strictEqual(a.length, b.length, why)
	a.forEach((p, i) => {
		assert.isBelow(
			Math.hypot(p.x - (b[i]?.x ?? Number.NaN), p.y - (b[i]?.y ?? Number.NaN)),
			far,
			why,
		)
	})
}

const get = (shapes: ReadonlyArray<Shape>, id: string): Shape => {
	const found = shapes.find((s) => s.id === id)
	assert.isDefined(found)
	return found
}
const seenIn = (shapes: ReadonlyArray<Shape>, id: string) =>
	seen(indexScene(shapes), get(shapes, id))

const rested: CanvasViewportModel = {
	camera: { x: 0, y: 0, zoom: 1 },
	size: { w: 1200, h: 900 },
	gesture: { _tag: "Idle" },
	hover: null,
	pointer: null,
	space: false,
	alt: false,
	scope: null,
	editing: null,
	draft: "",
	holdDraft: false,
	revealed: null,
	pendingReveal: null,
	trail: [],
	nonce: "t",
	counter: 0,
}
const none = { shift: false, alt: false, mod: false }

/** The board after a press at one place, a drag to another, and a release; Mod keeps it off the guides. */
const dragged = (
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
	from: Point,
	to: Point,
	tool: CanvasViewportProps["tool"] = "select",
): ReadonlyArray<Shape> => {
	const props: CanvasViewportProps = { label: "Board", shapes, selection, tool, sketch: true }
	const keys = { ...none, mod: true }
	const first = {
		...from,
		by: "mouse" as const,
		button: 0,
		clicks: 1,
		...none,
	}
	const pressed = reduce(props, rested, CanvasViewportMessage.PressedPointer(first)).model
	const moved = reduce(
		props,
		pressed,
		CanvasViewportMessage.MovedPointer({ ...to, by: "mouse", ...keys }),
	).model
	return reduce(
		props,
		moved,
		CanvasViewportMessage.ReleasedPointer({ ...to, ...keys }),
	).events.reduce(
		(all, event) => (event._tag === "RequestedChange" ? applyChanges(all, event.changes) : all),
		shapes,
	)
}

/** A frame turned a quarter about 300, 200, with a small rectangle in it. */
const quarter = (turn = 90): ReadonlyArray<Shape> => [
	shape("f", "frame", { x: 100, y: 100, w: 400, h: 200, rotation: turn }),
	shape("r", "rect", {
		parent: "f",
		x: 150,
		y: 150,
		w: 80,
		h: 40,
		fills: [{ id: "f", color: "#112233" }],
	}),
]

describe("a shape in turned shapes", () => {
	it("is hit where it is drawn, and pictured there, alone or with the board", () => {
		const roll = dice(41)
		for (let n = 0; n < 80; n += 1) {
			const shapes = nested(roll)
			const index = indexScene(shapes)
			const d = get(shapes, "d")
			const corners = cornersOf(seen(index, d))
			for (let k = 0; k < 40; k += 1) {
				const p = { x: roll(-500, 500), y: roll(-500, 500) }
				const deep = depth(corners, p)
				// not within a hair of the edge, where either is right
				if (Math.abs(deep) > 0.01) {
					assert.strictEqual(hitsShape(index, d, p, 0), deep > 0)
				}
			}
			const middle = center(seen(index, d))
			assert.isTrue(hitsShape(index, d, middle, 0))
			const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)]
			const bounds = boundsOf(index, d)
			near(
				[bounds, { x: bounds.x + bounds.w, y: bounds.y + bounds.h }],
				[
					{ x: Math.min(...xs), y: Math.min(...ys) },
					{ x: Math.max(...xs), y: Math.max(...ys) },
				],
				0.01,
				"the box round it",
			)
			for (const ids of [undefined, ["d"], ["b"]]) {
				const picture = sceneToSvg(
					shapes.map((s) => (s.id === "d" ? s : { ...s, fills: [] })),
					{ background: null, look: "design", sketch: false },
					ids,
				)
				near(
					pictured(picture?.svg ?? "", "rgb(17 34 51 / 1)"),
					corners,
					0.1,
					`in a picture of ${ids?.[0] ?? "all"}`,
				)
			}
		}
	})

	it("goes the way it is dragged, and keeps the corner opposite the one it is sized by", () => {
		for (const turn of [90, 33, -140]) {
			const shapes = quarter(turn)
			const was = seenIn(shapes, "r")
			const at = center(was)
			const moved = seenIn(dragged(shapes, ["r"], at, { x: at.x + 20, y: at.y - 10 }), "r")
			near([center(moved)], [{ x: at.x + 20, y: at.y - 10 }], 1, "moved")
			assert.closeTo(moved.rotation ?? 0, was.rotation ?? 0, 1e-6)

			const props: CanvasViewportProps = {
				label: "Board",
				shapes,
				selection: ["r"],
				tool: "select",
				sketch: true,
			}
			assert.closeTo(
				handlesShown(indexScene(shapes), rested.camera, props, rested)?.box?.rotation ?? 0,
				was.rotation ?? 0,
				1e-6,
			)
			const [nw, , se] = cornersOf(was)
			assert.isDefined(nw)
			assert.isDefined(se)
			const out = rotatePoint({ x: 30, y: 20 }, { x: 0, y: 0 }, was.rotation ?? 0)
			const sized = seenIn(dragged(shapes, ["r"], se, { x: se.x + out.x, y: se.y + out.y }), "r")
			near(
				[cornersOf(sized)[0] ?? { x: Number.NaN, y: Number.NaN }],
				[nw],
				1.5,
				"the corner that stays",
			)
			assert.closeTo(sized.w, 110, 1.5)
			assert.closeTo(sized.h, 60, 1.5)
		}
	})

	it("stays where it is seen when it is taken out, put in, or what it is in is taken apart", () => {
		const roll = dice(97)
		for (let n = 0; n < 60; n += 1) {
			const shapes = nested(roll)
			const was = cornersOf(seenIn(shapes, "d"))
			const out = applyChanges(shapes, [reparent(["d"], null)])
			near(cornersOf(get(out, "d")), was, 0.01, "out")
			near(
				cornersOf(seenIn(applyChanges(out, [reparent(["d"], "b")]), "d")),
				was,
				0.01,
				"in another",
			)
		}
		const group = [
			shape("g", "group", { rotation: 40 }),
			shape("p", "rect", { parent: "g", x: 0 }),
			shape("q", "rect", { parent: "g", x: 300, y: 80 }),
		]
		const whole = applyChanges(group, [])
		const { changes } = runCommand(whole, ["g"], "ungroup", (i) => `n${i}`)
		const apart = applyChanges(whole, changes)
		assert.isUndefined(apart.find((s) => s.id === "g"))
		for (const id of ["p", "q"]) {
			near(cornersOf(get(apart, id)), cornersOf(seenIn(whole, id)), 0.01, id)
		}
	})

	it("stays where it is seen when it is taken out with what it is in, whichever is named first", () => {
		const shapes: ReadonlyArray<Shape> = [
			{ id: "f", name: "f", kind: "frame", x: 0, y: 0, w: 400, h: 400, rotation: 30 },
			{ id: "p", name: "p", kind: "rect", x: 50, y: 50, w: 200, h: 200, rotation: 20, parent: "f" },
			{ id: "c", name: "c", kind: "rect", x: 60, y: 60, w: 40, h: 40, parent: "p" },
		]
		const placesIn = (all: ReadonlyArray<Shape>) => {
			const index = indexScene(all)
			return ["p", "c"].flatMap((id) =>
				all.flatMap((each) => {
					const { x, y, rotation } = seen(index, each)
					return each.id === id ? [[Math.round(x * 1000), Math.round(y * 1000), rotation]] : []
				}),
			)
		}
		for (const ids of [
			["p", "c"],
			["c", "p"],
		]) {
			assert.deepStrictEqual(
				placesIn(applyChanges(shapes, [reparent(ids, null)])),
				placesIn(shapes),
				ids.join(),
			)
		}
	})

	it("lines up and is flipped by where it is seen", () => {
		const shapes = [...quarter(33), shape("o", "rect", { x: 600, y: 400 })]
		const lined = applyChanges(shapes, alignChanges(shapes, ["r", "o"], "left"))
		const index = indexScene(lined)
		assert.closeTo(boundsOf(index, get(lined, "r")).x, boundsOf(index, get(lined, "o")).x, 1)
		const { changes } = runCommand(shapes, ["r"], "flip-x", (i) => `n${i}`)
		const before = seenIn(shapes, "r")
		const flipped = seenIn(applyChanges(shapes, changes), "r")
		near([center(flipped)], [center(before)], 1, "in its place")
		assert.closeTo(flipped.rotation ?? 0, -(before.rotation ?? 0), 0.1)
	})

	it("is drawn, and pasted, level in a turned frame", () => {
		const made = dragged(quarter(), [], { x: 260, y: 300 }, { x: 320, y: 340 }, "rect").find(
			(s) => s.id !== "f" && s.id !== "r",
		)
		assert.isDefined(made)
		assert.strictEqual(made.parent, "f")
		assert.strictEqual(made.rotation, -90)
		const drawn = seen(indexScene([...quarter(), made]), made)
		near(
			[drawn, { x: drawn.x + drawn.w, y: drawn.y + drawn.h }],
			[
				{ x: 260, y: 300 },
				{ x: 320, y: 340 },
			],
			0.01,
			"drawn",
		)
		const shapes = [...quarter(), shape("o", "rect", { x: 900, y: 0, w: 60, h: 40 })]
		const { canvas } = pasteCanvas(
			{ ...canvasState(shapes), selection: ["f"] },
			copyShapes(shapes, ["o"]),
			"n",
		)
		const pasted = canvas.shapes.find((s) => s.parent === "f" && s.id !== "r")
		assert.isDefined(pasted)
		const at = seen(indexScene(canvas.shapes), pasted)
		assert.closeTo(at.rotation ?? 0, 0, 1e-6)
		near([center(at)], [{ x: 300, y: 200 }], 1, "pasted")
	})

	it("is met at its edge as it is seen by a line from outside, which goes with it", () => {
		const line = shape("l", "arrow", {
			x: 700,
			y: 0,
			w: 0,
			h: 0,
			from: { x: 900, y: 140 },
			to: { x: 0, y: 0, shape: "r" },
		})
		for (const turn of [90, 33]) {
			const shapes = [...quarter(turn), line]
			const index = indexScene(shapes)
			const [, end] = onBoard(index, line, connectorEnds(index, line))
			assert.isDefined(end)
			const off = -depth(cornersOf(seen(index, get(shapes, "r"))), end)
			assert.isAtLeast(off, -0.5)
			assert.isBelow(off, 12)
			// a line in the same frame, let out of it, does not move
			const inside = shape("k", "line", {
				parent: "f",
				x: 200,
				y: 150,
				w: 100,
				h: 60,
				from: { x: 200, y: 150 },
				to: { x: 300, y: 170 },
				points: [[40, 60]],
			})
			const both = [...quarter(turn), inside]
			const was = indexScene(both)
			const out = applyChanges(both, [reparent(["k"], null)])
			near(
				connectorEnds(indexScene(out), get(out, "k")),
				onBoard(was, inside, connectorEnds(was, inside)),
				0.01,
				"a line let out",
			)
		}
	})
})
