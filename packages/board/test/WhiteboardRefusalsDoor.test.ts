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
	run("WhiteboardDraw", {
		whiteboard: id,
		shapes: [
			{ id: "r1", kind: "rect", x: 0, y: 0 },
			{ id: "r2", kind: "rect", x: 100, y: 0 },
			{ id: "a1", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 50, y: 50 } },
		],
	})
	return { board, id, run }
}

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// SEEN (KIR-1471): three refusals of the whiteboard door gave a reason that was not the cause
describe("what the whiteboard door says when it refuses", () => {
	it("binds ends only to existing shapes or earlier shapes in this draw", () => {
		const { run, id, board } = door()
		const rect = { kind: "rect", id: "box", x: 10, y: 20 }
		const arrow = (shape: string) => ({
			kind: "arrow",
			id: "link",
			from: { shape, x: 0, y: 0 },
			to: { x: 50, y: 50 },
		})
		const before = board.whiteboards.read(id)
		for (const shape of ["nope", "link", "box"]) {
			assert.strictEqual(
				refusedBy(() => run("WhiteboardDraw", { whiteboard: id, shapes: [arrow(shape), rect] })),
				`There is no shape ${shape} on Flow.`,
			)
		}
		for (const shape of ["nope", "a1"]) {
			assert.strictEqual(
				refusedBy(() =>
					run("WhiteboardEdit", {
						whiteboard: id,
						shape: "a1",
						set: { to: { shape, x: 2, y: 3 } },
					}),
				),
				`There is no shape ${shape} on Flow.`,
			)
		}
		assert.deepStrictEqual(board.whiteboards.read(id), before)
		run("WhiteboardDraw", { whiteboard: id, shapes: [rect, arrow("box")] })
		assert.deepInclude(board.whiteboards.shape(id, "link")?.["from"], { shape: "box" })
	})
	it("names the missing frame for an unnamed shape", () => {
		const { run, id } = door()
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardDraw", {
					whiteboard: id,
					shapes: [{ kind: "rect", x: 0, y: 0, into: "nope" }],
				}),
			),
			"There is no frame or group nope on Flow.",
		)
	})
	it("names an id given twice in one draw, not a shape that is there already", () => {
		const { board, id, run } = door()
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardDraw", {
					whiteboard: id,
					shapes: [
						{ id: "d", kind: "rect", x: 0, y: 0 },
						{ id: "d", kind: "rect", x: 10, y: 10 },
					],
				}),
			),
			"The id d is given to two shapes in this call.",
		)
		assert.isUndefined(board.whiteboards.shape(id, "d"))
	})

	it("refuses a shape put before itself, naming that, and moves nothing", () => {
		const { board, id, run } = door()
		const order = () => board.whiteboards.read(id).shapes.map((shape) => shape["id"])
		const before = order()
		assert.strictEqual(
			refusedBy(() => run("WhiteboardMove", { whiteboard: id, shapes: ["r1"], before: "r1" })),
			"The shape r1 cannot go under itself.",
		)
		assert.deepStrictEqual(order(), before)
		// another shape is still found to go under
		run("WhiteboardMove", { whiteboard: id, shapes: ["r2"], before: "r1" })
		assert.isTrue(order().indexOf("r2") < order().indexOf("r1"))
	})

	it("says an arrow, with the article it takes", () => {
		const { run, id } = door()
		assert.strictEqual(
			refusedBy(() => run("WhiteboardEdit", { whiteboard: id, shape: "a1", set: { x: 5 } })),
			"An arrow is placed by its ends: give from and to, not x, y, w or h.",
		)
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardDraw", {
					whiteboard: id,
					shapes: [{ id: "l1", kind: "line", x: 5, from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }],
				}),
			),
			"A line is placed by its ends: give from and to, not x, y, w or h.",
		)
	})

	it("names a frame that is not there for a library item put into it, not an id made for the copy", () => {
		const { board, id, run } = door()
		board.whiteboardItems.add(
			{ id: "item1", name: "Box", shapes: [{ id: "box", kind: "rect", parent: null, x: 0, y: 0 }] },
			person(ADA, 2),
		)
		const before = board.whiteboards.read(id).shapes.length
		assert.strictEqual(
			refusedBy(() =>
				run("WhiteboardPlace", { whiteboard: id, item: "item1", x: 0, y: 0, into: "nope" }),
			),
			"There is no frame or group nope on Flow.",
		)
		assert.strictEqual(board.whiteboards.read(id).shapes.length, before)
	})
})
