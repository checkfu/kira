import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN (KIR-1388): a message an automation's run posted read only as its bot, at the door as on
// the page, where an issue's activity names the automation and the run

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at = 10) => person(ADA, at)

const posting: Definition = {
	trigger: { kind: "manual" },
	start: "look",
	steps: { look: { kind: "agent", prompt: "Say hello.", next: null } },
	bot: BOT,
	budget: 100,
}

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.channels.create({ id: "c1", title: "roads" }, ada(2), "c1")
	board.automations.create({ id: "a1", title: "Rows to roads" }, ada(3), "a1")
	const saved = board.automations.saveDraft("a1", 0, posting, ada(4), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
	const ran = board.automations.runNow("a1", ada(6), "r1")
	const run = ran.outcome === "admitted" ? ran.run : ""
	let made = 0
	const call = (inRun: boolean): DoorCall => ({
		actor: { ...actorOf(ADA, BOT, "mcp", 20), ...(inRun ? { run } : {}) },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(made += 1)}`,
	})
	return { board, call, run, door: makeDoor(board) }
}

describe("a message an automation's run posted", () => {
	it("names the automation and the run, at the door and in the thread's read", () => {
		const { board, call, run, door } = setUp()
		door.act(
			{ command: "MessagePost", input: { channel: "roads", body: "A new row" }, key: "m1" },
			call(true),
		)
		door.act(
			{ command: "MessagePost", input: { channel: "roads", body: "By hand" }, key: "m2" },
			call(false),
		)
		const thread = door.get({ channel: "roads" }, call(false)).channel?.thread ?? []
		assert.deepStrictEqual(
			thread.map((message) => [message.body, message.by, message.run]),
			[
				["A new row", "Ada via Claude, via automation Rows to roads, run 1", run],
				["By hand", "Ada via Claude", undefined],
			],
		)
		const ids = board.messages.thread("channel", "c1").map((message) => message.id)
		const runs = board.madeInRuns("message", ids)
		assert.deepStrictEqual(
			ids.map((id) => runs.get(id) ?? null),
			[{ id: run, number: 1, automation: "a1", title: "Rows to roads" }, null],
		)
	})

	// SEEN (KIR-1170): a change an automation's run made read as its bot's own, where the page names the run
	it("names the automation and the run on a change it made, in an issue's activity and the workspace's", () => {
		const { board, call, run, door } = setUp()
		board.issues.file({ id: "i1", title: "Bug" }, ada(7), "f1")
		door.act(
			{ command: "IssueSetPriority", input: { issue: "KIR-1", priority: "high" }, key: "p1" },
			call(true),
		)
		door.act(
			{ command: "IssueSetStatus", input: { issue: "KIR-1", status: "todo" }, key: "s1" },
			call(false),
		)
		const lines = (found: ReadonlyArray<{ did: string; by: string; run?: string | undefined }>) =>
			found.flatMap((line) =>
				line.did === "set the priority" || line.did === "set the status"
					? [[line.did, line.by, line.run]]
					: [],
			)
		const expected = [
			["set the priority", "Ada via Claude, via automation Rows to roads, run 1", run],
			["set the status", "Ada via Claude", undefined],
		]
		assert.deepStrictEqual(lines(door.activity({ issue: "KIR-1" }, call(false)).lines), expected)
		assert.deepStrictEqual(lines(door.activity({}, call(false)).lines), expected)
	})
})
