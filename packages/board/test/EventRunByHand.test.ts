import { Result, Schema } from "effect"
import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN (KIR-1389): AutomationRun on an automation started by an issue's event queued a run with
// no trigger body, which failed and marked it failing for everyone; given the issue, it was
// refused "run it from its own page", a page with no Run

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at = 10) => person(ADA, at)

const bugsGoHigh: Definition = {
	trigger: { kind: "event", on: "issue" },
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at {{trigger.body.key}}.", next: null } },
	bot: BOT,
	budget: 100,
}

const setUp = () => {
	const db = memory()
	const board = makeBoard(db)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.issues.file({ id: "i1", title: "The app is slow" }, ada(2), "i1")
	board.automations.create({ id: "a1", title: "Bugs go high" }, ada(3), "a1")
	const saved = board.automations.saveDraft("a1", 0, bugsGoHigh, ada(4), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
	const call: DoorCall = {
		actor: actorOf(ADA, BOT, "mcp", 20),
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_x`,
	}
	return { db, board, call, door: makeDoor(board) }
}

const Body = Schema.fromJsonString(Schema.Struct({ title: Schema.String }))

describe("an automation started by an event, run through the door", () => {
	it("with no record, is refused before any run is queued", () => {
		const { board, call, door } = setUp()
		const result = answering(() =>
			door.act({ command: "AutomationRun", input: { automation: "a1" }, key: "r1" }, call),
		)
		assert.isTrue(Result.isFailure(result))
		if (Result.isFailure(result)) {
			assert.strictEqual(result.failure.refused, "NotAllowedHere")
			assert.strictEqual(
				result.failure.reason,
				"It starts by itself on an issue: give the issue's key, such as KIR-12, to run it on as `record`, or test it on its page.",
			)
		}
		assert.deepStrictEqual(board.automations.runs("a1"), [])
	})

	it("with the issue, runs on it as its event would have given it", () => {
		const { db, board, call, door } = setUp()
		const ran = door.act(
			{ command: "AutomationRun", input: { automation: "a1", record: "i1" }, key: "r1" },
			call,
		)
		assert.strictEqual(ran.done, "Queued the run a1.1")
		const input = rows(
			db,
			Schema.Struct({ input: Body }),
			"SELECT input FROM automation_runs WHERE id = ?",
			"a1.1",
		)[0]?.input
		assert.strictEqual(input?.title, "The app is slow")
		assert.lengthOf(board.automations.runs("a1"), 1)
	})

	// SEEN (KIR-1202): the door names an issue by its key, and its id is never shown, so a record given by
	// key was refused "That isn't here"
	it("takes the issue by its key, as the door names it, and says what to give when none is found", () => {
		const { board, call, door } = setUp()
		const key = board.issues.get("i1")?.number
		const ran = door.act(
			{ command: "AutomationRun", input: { automation: "a1", record: `KIR-${key}` }, key: "r1" },
			call,
		)
		assert.strictEqual(ran.done, "Queued the run a1.1")
		const result = answering(() =>
			door.act(
				{ command: "AutomationRun", input: { automation: "a1", record: "KIR-999" }, key: "r2" },
				call,
			),
		)
		assert.isTrue(Result.isFailure(result))
		if (Result.isFailure(result)) {
			assert.include(result.failure.reason, "Issue keys look like KIR-12")
		}
		assert.lengthOf(board.automations.runs("a1"), 1)
	})
})
