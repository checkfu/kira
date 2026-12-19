import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1265): a 100 by 60 rect drawn with a long label was drawn about 1000 tall, its label
// wrapped inside, while the board kept and get read it 100 by 60: the next shape went on top
describe("a shape drawn at the door with a label longer than it holds", () => {
	it("is kept and read grown to hold its words, and one whose words fit keeps its size", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act, get } = makeDoor(board, false)
		const id =
			act({ command: "WhiteboardCreate", input: { title: "Notes" }, key: "w" }, call).doc?.id ?? ""
		const long = "This is a long note. ".repeat(20).trim()
		act(
			{
				command: "WhiteboardDraw",
				input: {
					whiteboard: id,
					shapes: [
						{ id: "long", kind: "rect", x: 0, y: 0, w: 100, h: 60, text: long },
						{ id: "oval", kind: "ellipse", x: 200, y: 0, w: 160, h: 80, text: long },
						{ id: "short", kind: "rect", x: 400, y: 0, w: 100, h: 60, text: "Go" },
						{ id: "bare", kind: "diamond", x: 600, y: 0, w: 120, h: 100 },
					],
				},
				key: "d",
			},
			call,
		)
		const read = (shape: string) =>
			get({ doc: id }, call).doc?.shapes?.find((each) => each["id"] === shape)
		// the heights the canvas's heightToHold (Labels.ts) gives these where it reckons each letter
		// at its average width, as it does with no page to measure in
		assert.strictEqual(read("long")?.["h"], 1510)
		assert.strictEqual(read("long")?.["w"], 100)
		assert.strictEqual(read("oval")?.["h"], 2136)
		assert.strictEqual(read("short")?.["h"], 60)
		assert.strictEqual(read("bare")?.["h"], 100)
	})
})
