import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1337): WhiteboardEdit took w 0 and h 0: the rect's outline was gone, its words stood
// one letter to a line, and a click on them picked nothing
describe("a whiteboard shape's size at the door", () => {
	it("is refused at none, drawn or changed, and kept as it was", () => {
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
		const refused = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			Result.isFailure(
				answering(() => {
					run(command, input)
				}),
			)
		const id = run("WhiteboardCreate", { title: "Notes" }).doc?.id ?? ""
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "zero", kind: "rect", x: 300, y: 200, w: 100, h: 80, text: "zero me" }],
		})
		assert.isTrue(refused("WhiteboardEdit", { whiteboard: id, shape: "zero", set: { w: 0, h: 0 } }))
		assert.isTrue(refused("WhiteboardEdit", { whiteboard: id, shape: "zero", set: { h: 0 } }))
		assert.isTrue(
			refused("WhiteboardDraw", {
				whiteboard: id,
				shapes: [{ id: "flat", kind: "rect", x: 0, y: 0, w: 0, h: 80 }],
			}),
		)
		const zero = board.whiteboards.shape(id, "zero")
		assert.deepStrictEqual([zero?.["w"], zero?.["h"]], [100, 80])
		assert.isUndefined(board.whiteboards.shape(id, "flat"))
		run("WhiteboardEdit", { whiteboard: id, shape: "zero", set: { w: 1, h: 1 } })
		assert.deepStrictEqual([board.whiteboards.shape(id, "zero")?.["w"]], [1])
	})
})
