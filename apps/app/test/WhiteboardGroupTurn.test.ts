import { makeBoard } from "@kira/board/Board"
import { center, rotatePoint } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { seen } from "@kira/board/SketchTurn"
import { person } from "@kira/board/Values"
import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import {
	canvasState,
	changeCanvas,
	commandCanvas,
} from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { carriedOver, undo } from "../src/ui/uicontext/components/canvas/History.ts"
import {
	connectorEnds,
	indexScene,
	moveChanges,
	onBoard,
	patch,
	remove,
	reparent,
	settle,
	Shape,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import { rotateChanges } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { alike, carried, changesBetween } from "../src/whiteboard/Sync.ts"

// A group keeps no turn of its own: turned, what it holds is turned; and one kept turned from before
// has its turn taken off by the first change in it, with all of it left where it is seen.

const ADA = "ada@example.com"
const shape = (id: string, kind: Shape["kind"], rest: Partial<Shape>): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 60,
	...rest,
})

/** A turned group kept from before: two boxes, one with a label, a group in it turned too, a line with a bend, and one bound from outside. */
const old: ReadonlyArray<Shape> = settle([
	shape("g", "group", { x: 100, y: 100, w: 400, h: 300, rotation: 40 }),
	shape("a", "rect", { parent: "g", x: 100, y: 100 }),
	shape("a-label", "text", { parent: "a", x: 108, y: 118, w: 84, h: 25, text: "Hi" }),
	shape("b", "rect", { parent: "g", x: 400, y: 340, rotation: 15 }),
	shape("in", "group", { parent: "g", x: 250, y: 150, w: 100, h: 60, rotation: -25 }),
	shape("c", "ellipse", { parent: "in", x: 250, y: 150 }),
	shape("line", "line", {
		parent: "g",
		x: 150,
		y: 250,
		w: 100,
		h: 80,
		from: { x: 150, y: 250 },
		to: { x: 250, y: 270 },
		points: [[40, 80]],
	}),
	shape("arrow", "arrow", {
		x: 700,
		y: 0,
		w: 1,
		h: 1,
		from: { x: 900, y: 40 },
		to: { x: 0, y: 0, shape: "b" },
	}),
])

/** Where each shape is seen: the corners of a box, the points of a line. */
const places = (shapes: ReadonlyArray<Shape>): ReadonlyMap<string, ReadonlyArray<Point>> => {
	const index = indexScene(shapes)
	return new Map(
		shapes.flatMap((s) => {
			if (s.kind === "group") {
				return []
			}
			if (s.kind === "line" || s.kind === "arrow") {
				const bends = (s.points ?? []).map(([x, y]) => ({ x: s.x + x, y: s.y + y }))
				return [[s.id, onBoard(index, s, [...connectorEnds(index, s), ...bends])]]
			}
			const at = seen(index, s)
			return [
				[
					s.id,
					[
						{ x: at.x, y: at.y },
						{ x: at.x + at.w, y: at.y + at.h },
					].map((p) => rotatePoint(p, center(at), at.rotation ?? 0)),
				],
			]
		}),
	)
}

/** That shapes are seen where they were, but for some that went `by`. */
const stands = (
	now: ReadonlyArray<Shape>,
	was: ReadonlyArray<Shape>,
	moved: Readonly<Record<string, Point>> = {},
	but: ReadonlyArray<string> = [],
) => {
	const before = places(was)
	for (const [id, points] of places(now)) {
		if (but.includes(id)) {
			continue
		}
		const by = moved[id] ?? { x: 0, y: 0 }
		points.forEach((p, i) => {
			const from = before.get(id)?.[i]
			assert.isDefined(from)
			assert.isBelow(Math.hypot(p.x - from.x - by.x, p.y - from.y - by.y), 1, id)
		})
	}
}
const turns = (shapes: ReadonlyArray<Shape>) =>
	shapes.flatMap((s) => (s.kind === "group" && (s.rotation ?? 0) !== 0 ? [s.id] : []))

const drawable = Schema.decodeUnknownSync(Shape)
const sent = Schema.decodeUnknownSync(Schema.Array(WhiteboardChange))

/** A real board that holds the old group, and the ways a page and an undo change it. */
const kept = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.docs.create({ id: "w", kind: "whiteboard", title: "Plan" }, person(ADA, 2), "make")
	let keys = 0
	const send = (before: ReadonlyArray<Shape>, after: ReadonlyArray<Shape>) => {
		keys += 1
		// as it goes over the wire
		const changes = sent(carried(changesBetween(before, after)))
		board.whiteboards.change("w", changes, person(ADA, 10 + keys), `k${keys}`, "passes")
	}
	const read = () => board.whiteboards.read("w").shapes.map((each) => drawable(each))
	send([], old)
	return { board, send, read }
}

const moved = (shapes: ReadonlyArray<Shape>, id: string, x: number, y: number) =>
	changeCanvas(canvasState(shapes), [moveChanges(shapes, [id], x, y)]).shapes

describe("a turned group", () => {
	it("turns what it holds, and keeps no turn", () => {
		const level = settle(old.map((s) => (s.kind === "group" ? { ...s, rotation: 0 } : s)))
		const box = level.find((s) => s.id === "g")
		assert.isDefined(box)
		const origin = center(box)
		const state = changeCanvas(
			canvasState(level),
			rotateChanges(level, {
				_tag: "Rotating",
				ids: ["g"],
				origin,
				startAngle: 0,
				from: 0,
				angle: 40,
				bounds: box,
			}),
		)
		assert.deepStrictEqual(turns(state.shapes), [])
		const before = places(level)
		for (const id of ["a", "b", "c", "line"]) {
			places(state.shapes)
				.get(id)
				?.forEach((p, i) => {
					const to = rotatePoint(before.get(id)?.[i] ?? { x: 0, y: 0 }, origin, 40)
					assert.isBelow(Math.hypot(p.x - to.x, p.y - to.y), 1, id)
				})
		}
		assert.deepStrictEqual(undo(state).shapes, level)
	})

	it("kept from before stands until something in it is changed, and then only that moves", () => {
		assert.deepStrictEqual(turns(settle(old)), ["g", "in"])
		stands(settle(old), old)
		// a change elsewhere is not one in it
		assert.deepStrictEqual(turns(moved(old, "arrow", 5, 5)), ["g", "in"])
		for (const id of ["a", "b", "c", "in", "line", "g"]) {
			const by = { x: 60, y: -30 }
			const state = changeCanvas(canvasState(old), [moveChanges(old, [id], by.x, by.y)])
			const with_ =
				id === "g"
					? ["a", "a-label", "b", "c", "line"]
					: id === "in"
						? ["c"]
						: id === "a"
							? ["a", "a-label"]
							: [id]
			assert.deepStrictEqual(turns(state.shapes), [], id)
			// the arrow follows b
			stands(state.shapes, old, Object.fromEntries(with_.map((each) => [each, by])), ["arrow"])
			const back = undo(state).shapes
			assert.deepStrictEqual(turns(back), [])
			stands(back, old)
		}
		stands(changeCanvas(canvasState(old), [remove(["b"])]).shapes, old, {}, ["arrow"])
		stands(changeCanvas(canvasState(old), [reparent(["b"], null)]).shapes, old)
		stands(commandCanvas({ ...canvasState(old), selection: ["g"] }, "ungroup", "n").shapes, old)
		stands(
			changeCanvas(canvasState(old), [patch([{ id: "a", patch: { opacity: 0.5 } }])]).shapes,
			old,
		)
	})

	it("changed by two people at once is straightened once, and both changes stand", () => {
		for (const [first, second] of [
			["a", "b"],
			["b", "a"],
			["c", "line"],
		] as const) {
			const { read, send } = kept()
			const start = read()
			const one = moved(start, first, 60, -30)
			const other = moved(start, second, -20, 45)
			send(start, one)
			send(start, other)
			const now = settle(read())
			assert.deepStrictEqual(turns(now), [])
			const label = { [first === "a" ? "a-label" : "x"]: { x: 60, y: -30 } }
			const also = { [second === "a" ? "a-label" : "x"]: { x: -20, y: 45 } }
			stands(
				now,
				old,
				{ [first]: { x: 60, y: -30 }, [second]: { x: -20, y: 45 }, ...label, ...also },
				["arrow"],
			)
		}
	})

	it("taken apart by one as another moves something in it: both stand", () => {
		const { read, send } = kept()
		const start = read()
		const apart = commandCanvas({ ...canvasState(start), selection: ["g"] }, "ungroup", "n").shapes
		send(start, moved(start, "b", 60, -30))
		send(start, apart)
		stands(settle(read()), old, { b: { x: 60, y: -30 } }, ["arrow"])
	})

	it("is on the board as on the page after any of it", () => {
		const { read, send } = kept()
		const start = read()
		let state: CanvasState = canvasState(start)
		const step = (next: CanvasState) => {
			send(state.shapes, next.shapes)
			state = next
			stands(settle(read()), state.shapes)
			assert.deepStrictEqual(turns(read()), turns(state.shapes))
		}
		step(changeCanvas(state, [moveChanges(state.shapes, ["arrow"], 9, 9)]))
		step(changeCanvas(state, [moveChanges(state.shapes, ["a"], 60, -30)]))
		step({ ...state, ...undo(state) })
		step({ ...state, ...undo(state) })
		assert.deepStrictEqual(turns(state.shapes), [])
		stands(state.shapes, old)
	})

	it("gone back to after someone else's change keeps theirs, and is not turned again", () => {
		const { read, send } = kept()
		const start = read()
		const first = changeCanvas(canvasState(start), [moveChanges(start, ["arrow"], 9, 9)])
		const mine = changeCanvas(first, [moveChanges(first.shapes, ["a"], 60, -30)])
		send(start, first.shapes)
		send(first.shapes, mine.shapes)
		send(mine.shapes, moved(mine.shapes, "b", 10, 90))
		const theirs = settle(read())
		const history = carriedOver(mine.history, mine.shapes, theirs, alike)
		const once = undo({ shapes: theirs, selection: [], history })
		stands(once.shapes, old, { b: { x: 10, y: 90 } }, ["arrow"])
		const twice = undo(once)
		assert.deepStrictEqual(turns(twice.shapes), [])
		stands(twice.shapes, old, { b: { x: 10, y: 90 } }, ["arrow"])
	})

	it("put together again after someone moved something that was in it stays level", () => {
		const { read, send } = kept()
		const start = read()
		const mine = commandCanvas({ ...canvasState(start), selection: ["g"] }, "ungroup", "n")
		send(start, mine.shapes)
		send(mine.shapes, moved(mine.shapes, "b", 10, 90))
		const theirs = settle(read())
		const history = carriedOver(mine.history, mine.shapes, theirs, alike)
		const once = undo({ shapes: theirs, selection: [], history })
		assert.isTrue(once.shapes.some((s) => s.id === "g"))
		assert.deepStrictEqual(turns(once.shapes), [])
		stands(once.shapes, old, { b: { x: 10, y: 90 } }, ["arrow"])
	})

	it("undone from the board's history goes back as it was seen, with what changed since left", () => {
		const { board, read, send } = kept()
		const start = read()
		const one = moved(start, "a", 60, -30)
		send(start, one)
		const seq =
			board
				.history("doc", "w")
				.filter((line) => line.field === "canvas")
				.at(-1)?.seq ?? 0
		send(one, moved(one, "b", 10, 90))
		board.undo(seq, person(ADA, 90), "back")
		const now = settle(read())
		assert.deepStrictEqual(turns(now), [])
		stands(now, old, { b: { x: 10, y: 90 } }, ["arrow"])
	})
})
