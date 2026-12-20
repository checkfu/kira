import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN (KIR-1381): "KIR-280 blocked_by KIR-281", when KIR-280 already blocked KIR-281, was refused
// "The other issue already blocks this one", the wrong way round

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	let made = 0
	const call: DoorCall = {
		actor: actorOf(ADA, CLAUDE, "mcp", 20),
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(made += 1)}`,
	}
	const door = makeDoor(board)
	door.act({ command: "IssueFile", input: { title: "Schema" }, key: "f1" }, call)
	door.act({ command: "IssueFile", input: { title: "API" }, key: "f2" }, call)
	return { call, door }
}

const reasonOf = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? `${result.failure.refused}: ${result.failure.reason}` : "linked"
}

describe("a link that would make two issues block each other", () => {
	it("names which already blocks which, asked as blocks or as blocked_by", () => {
		const { call, door } = setUp()
		door.act(
			{ command: "IssueLink", input: { issue: "KIR-1", kind: "blocks", to: "KIR-2" }, key: "l1" },
			call,
		)
		const asked = (issue: string, kind: "blocks" | "blocked_by", to: string, key: string) =>
			reasonOf(() => door.act({ command: "IssueLink", input: { issue, kind, to }, key }, call))
		const said = "BlockingBothWays: KIR-1 already blocks KIR-2: two issues can't block each other."
		assert.strictEqual(asked("KIR-2", "blocks", "KIR-1", "l2"), said)
		assert.strictEqual(asked("KIR-1", "blocked_by", "KIR-2", "l3"), said)
	})
})
