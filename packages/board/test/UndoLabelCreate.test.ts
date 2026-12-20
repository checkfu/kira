import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN (KIR-1386): an agent made a label with LabelCreate, and its Undo of that change was refused
// "Only a person can do this, not an agent": the undo is the label's archive, which is a person's

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	const call: DoorCall = {
		actor: actorOf(ADA, CLAUDE, "mcp", 20),
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_x`,
	}
	return { board, call, door: makeDoor(board) }
}

const refusedWhy = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.refused : "answered"
}

describe("an agent's Undo of its own LabelCreate", () => {
	it("archives the label, and the agent still archives no label by itself", () => {
		const { board, call, door } = setUp()
		door.act({ command: "LabelCreate", input: { name: "Scratch" }, key: "l1" }, call)
		const label = board.labels.named("Scratch")
		const made = board.history("label", label?.id ?? "").find((line) => line.field === "created")
		door.act({ command: "Undo", input: { change: made?.seq ?? 0 }, key: "u1" }, call)
		assert.isTrue(board.labels.get(label?.id ?? "")?.archived)
		assert.isUndefined(board.labels.named("Scratch"))
		// a person's label stays theirs: the agent neither renames nor archives it
		const theirs = board.labels.create(
			{ id: "l_bug", name: "Bug", color: "red" },
			person(ADA, 3),
			"l2",
		)
		assert.strictEqual(
			refusedWhy(() => board.labels.edit(theirs.id, "name", "Bug", "Bugs", call.actor, "e1")),
			"PeopleOnly",
		)
		assert.strictEqual(
			refusedWhy(() => board.labels.edit(theirs.id, "archived", false, true, call.actor, "e2")),
			"PeopleOnly",
		)
	})
})
