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
	return { board, id, run }
}

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// SEEN (KIR-1275): WhiteboardRemove of ids not on the whiteboard answered "Took zzz, yyy off" and
// kept a change for nothing; and an arrow on removed shapes kept holding their ids
describe("shapes taken off a whiteboard at the door", () => {
	it("refuses an id that is not there and changes nothing", () => {
		const { board, id, run } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "r1", kind: "rect", x: 0, y: 0, w: 80, h: 40 }],
		})
		const before = board.lastLine()
		assert.strictEqual(
			refusedBy(() => run("WhiteboardRemove", { whiteboard: id, shapes: ["r1", "zzz", "yyy"] })),
			"There is no shape zzz, yyy on Flow: nothing was taken off.",
		)
		assert.strictEqual(board.lastLine(), before)
		assert.isDefined(board.whiteboards.shape(id, "r1"))
		assert.strictEqual(
			run("WhiteboardRemove", { whiteboard: id, shapes: ["r1", "r1"] }).done,
			"Took r1 off Flow",
		)
	})

	it("lets go of an arrow's ends on what goes, each kept where it was drawn", () => {
		const { board, id, run } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [
				{ id: "f1", kind: "frame", x: 0, y: 0, w: 300, h: 300 },
				{ id: "r1", kind: "rect", x: 20, y: 20, w: 100, h: 100, into: "f1" },
				{ id: "r2", kind: "rect", x: 500, y: 20, w: 100, h: 100 },
				{
					id: "a1",
					kind: "arrow",
					from: { x: 120, y: 70, shape: "r1" },
					to: { x: 500, y: 70, shape: "r2" },
				},
			],
		})
		run("WhiteboardRemove", { whiteboard: id, shapes: ["f1"] })
		const arrow = board.whiteboards.shape(id, "a1") ?? {}
		assert.deepStrictEqual(arrow["from"], { x: 126, y: 70 })
		assert.deepInclude(arrow, { to: { x: 500, y: 70, shape: "r2" } })
		run("WhiteboardRemove", { whiteboard: id, shapes: ["r2"] })
		assert.deepStrictEqual(board.whiteboards.shape(id, "a1")?.["to"], { x: 494, y: 70 })
	})
})
