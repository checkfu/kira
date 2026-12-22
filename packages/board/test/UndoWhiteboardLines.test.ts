import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const OTHER = `agent_${"d".repeat(32)}`
const AT = 1_800_000_000_000

/** A whiteboard another agent drew two rects on, and the agent under test took both off. */
const removed = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const bot of [CLAUDE, OTHER]) {
		board.bots.connect(bot, bot, person(ADA, 1), { trusted: true })
	}
	let ids = 0
	const callOf = (by: string): DoorCall => ({
		actor: { by, kind: "agent", for: ADA, door: "mcp", at: AT },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	})
	const { act } = makeDoor(board, false)
	let keys = 0
	const run = (by: string, command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${(keys += 1)}` }, callOf(by))
	const id = run(OTHER, "WhiteboardCreate", { title: "Flow" }).doc?.id ?? ""
	run(OTHER, "WhiteboardDraw", {
		whiteboard: id,
		shapes: [
			{ id: "r1", kind: "rect", x: 0, y: 0, w: 80, h: 40 },
			{ id: "r2", kind: "rect", x: 200, y: 0, w: 80, h: 40 },
		],
	})
	run(CLAUDE, "WhiteboardRemove", { whiteboard: id, shapes: ["r1", "r2"] })
	const there = () =>
		["r1", "r2"].filter((shape) => board.whiteboards.shape(id, shape) !== undefined)
	return { board, run, there }
}

// SEEN (KIR-1362): UndoSession said a whiteboard step "changed since" though nothing touched it,
// where Undo of the same change put both shapes back
describe("an undo of many changes, with a whiteboard step among them", () => {
	it("puts the shapes back through UndoSession, as Undo does", () => {
		const { run, there } = removed()
		assert.deepStrictEqual(there(), [])
		assert.strictEqual(
			run(CLAUDE, "UndoSession", {}).done,
			"Put back 1 of this agent's changes today",
		)
		assert.deepStrictEqual(there(), ["r1", "r2"])
	})

	it("puts them back through a person's undo of the agent's changes", () => {
		const { board, there } = removed()
		const ran = board.undoGroups.run(
			board.undoGroups.plan({ by: CLAUDE, from: AT - 1, until: AT + 1 }, person(ADA, AT + 9)),
			person(ADA, AT + 10),
			"group",
		)
		assert.deepInclude(ran, { undone: 1, left: 0 })
		assert.deepStrictEqual(there(), ["r1", "r2"])
	})
})
