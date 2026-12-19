import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person as personAt } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", personAt(ADA, 1))
	board.bots.connect(CLAUDE, CLAUDE, personAt(ADA, 1), { trusted: true })
	let ids = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const { act, get } = makeDoor(board, false)
	const id =
		act({ command: "WhiteboardCreate", input: { title: "Flow" }, key: "new" }, call).doc?.id ?? ""
	const read = (shape: string) =>
		get({ doc: id }, call).doc?.shapes?.find((each) => each["id"] === shape) ?? {}
	return { act, call, id, read }
}

const End = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	shape: Schema.optional(Schema.String),
})
type End = typeof End.Type
const endOf = Schema.decodeUnknownSync(End)

/** How far a point is from a shape's middle. */
const fromMiddle = (end: End, middle: { readonly x: number; readonly y: number }) =>
	Math.hypot(end.x - middle.x, end.y - middle.y)

// SEEN (KIR-1312): after the shape an arrow ends on moved, a read answered the arrow's ends where
// it was first drawn, so an agent read it ending in empty space the page never draws
describe("an arrow on shapes, read at the door", () => {
	it("answers its ends on the edge of where its shapes are now, and its box from them", () => {
		const { act, call, id, read } = door()
		act(
			{
				command: "WhiteboardDraw",
				input: {
					whiteboard: id,
					shapes: [
						{ id: "a", kind: "rect", x: 100, y: 100, w: 100, h: 100 },
						{ id: "b", kind: "ellipse", x: 400, y: 100, w: 100, h: 100 },
						{
							id: "ar",
							kind: "arrow",
							from: { x: 200, y: 150, shape: "a" },
							to: { x: 400, y: 150, shape: "b" },
						},
					],
				},
				key: "draw",
			},
			call,
		)
		act(
			{
				command: "WhiteboardEdit",
				input: { whiteboard: id, shape: "b", set: { x: 400, y: 400 } },
				key: "move",
			},
			call,
		)
		const arrow = read("ar")
		const to = endOf(arrow["to"])
		const from = endOf(arrow["from"])
		assert.strictEqual(to.shape, "b")
		assert.strictEqual(from.shape, "a")
		// on the ellipse's edge at its new place, a small gap off it, and toward the rect
		const near = fromMiddle(to, { x: 450, y: 450 })
		assert.isAbove(near, 50)
		assert.isBelow(near, 60)
		assert.isBelow(to.x, 450)
		assert.isBelow(to.y, 450)
		// on the rect's edge, facing the ellipse below and to its right
		assert.isAbove(from.x, 150)
		assert.isAbove(from.y, 150)
		assert.isAtMost(Math.max(Math.abs(from.x - 150), Math.abs(from.y - 150)), 60)
		assert.deepInclude(arrow, {
			x: Math.min(from.x, to.x),
			y: Math.min(from.y, to.y),
			w: Math.abs(to.x - from.x),
			h: Math.abs(to.y - from.y),
		})
	})

	it("answers an arrow with no shape at its ends as it was drawn", () => {
		const { act, call, id, read } = door()
		act(
			{
				command: "WhiteboardDraw",
				input: {
					whiteboard: id,
					shapes: [{ id: "ar", kind: "arrow", from: { x: 10, y: 20 }, to: { x: 110, y: 20 } }],
				},
				key: "draw",
			},
			call,
		)
		assert.deepInclude(read("ar"), { from: { x: 10, y: 20 }, to: { x: 110, y: 20 }, x: 10, w: 100 })
	})
})
