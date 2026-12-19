import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	let ids = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const { act } = makeDoor(board, false)
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${(keys += 1)}` }, call)
	const id = run("WhiteboardCreate", { title: "Flow" }).doc?.id ?? ""
	const parent = (shape: string) => board.whiteboards.shape(id, shape)?.["parent"]
	return { id, run, parent }
}

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// SEEN (KIR-1378): WhiteboardMove put a rect into a sticky note and WhiteboardDraw an ellipse into
// that rect; dragging the sticky then dragged both from across the board
describe("what a shape goes into at the door", () => {
	it("is a frame or a group: a sticky note or a rectangle is refused, and nothing moves", () => {
		const { id, run, parent } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [
				{ id: "fa", kind: "frame", x: 0, y: 0, w: 600, h: 400 },
				{ id: "s1", kind: "sticky", x: 60, y: 60, into: "fa" },
				{ id: "r1", kind: "rect", x: 400, y: 300, w: 80, h: 40, into: "fa" },
			],
		})
		assert.strictEqual(
			refusedBy(() => run("WhiteboardMove", { whiteboard: id, shapes: ["r1"], into: "s1" })),
			"s1 is a sticky note: only a frame or a group holds shapes.",
		)
		assert.strictEqual(parent("r1"), "fa")
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardDraw", {
					whiteboard: id,
					shapes: [{ id: "e1", kind: "ellipse", x: 10, y: 10, into: "r1" }],
				}),
			),
			"r1 is a rectangle: only a frame or a group holds shapes.",
		)
		assert.isUndefined(parent("e1"))
		// into a shape drawn in the same call, as into one there already
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardDraw", {
					whiteboard: id,
					shapes: [
						{ id: "n1", kind: "sticky", x: 0, y: 500 },
						{ id: "t1", kind: "text", x: 0, y: 600, text: "Hi", into: "n1" },
					],
				}),
			),
			"n1 is a sticky note: only a frame or a group holds shapes.",
		)

		// a frame still takes them, and a shape named twice is moved and said once
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "fb", kind: "frame", x: 700, y: 0, w: 300, h: 300 }],
		})
		assert.include(
			run("WhiteboardMove", { whiteboard: id, shapes: ["r1", "r1"], into: "fb" }).done,
			"Moved r1 on Flow",
		)
		assert.strictEqual(parent("r1"), "fb")
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "e2", kind: "ellipse", x: 710, y: 10, into: "fb" }],
		})
		assert.strictEqual(parent("e2"), "fb")
	})
})
