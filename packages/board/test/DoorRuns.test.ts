import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { ranStep } from "../src/AutomationTrace.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { RUN_WORDS_MOST } from "../src/DoorRuns.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { Result } from "effect"

// An agent reads how a run of an automation it made went, with the id AutomationRun answered.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const flow: Definition = {
	trigger: { kind: "manual" },
	start: "file",
	steps: {
		file: { kind: "act", command: "IssueFile", input: { title: "One" }, next: "done" },
		done: { kind: "end", result: "{{nodes.file.output.key}}" },
	},
	bot: CLAUDE,
	budget: 0,
}

const asking: Definition = {
	...flow,
	start: "look",
	steps: {
		look: {
			kind: "web",
			method: "GET",
			url: "https://example.com/news",
			next: "file",
		},
		file: { kind: "act", command: "IssueFile", input: { title: "One" }, next: null },
	},
}

const setUp = (definition: Definition = flow) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2), { trusted: true })
	board.automations.create({ id: "a1", title: "File one" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, definition, person(ADA, 4), "d1")
	assert.deepStrictEqual(saved.problems, [])
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
	const door = makeDoor(board, true)
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_1`,
	}
	const { done } = door.act(
		{ command: "AutomationRun", input: { automation: "a1" }, key: "r1" },
		call,
	)
	const id = done.replace("Queued the run ", "")
	const marked = () =>
		door.whoami({ ...call, actor: board.bots.admit(ADA, CLAUDE, "mcp", call.actor.at) }).marked
	return { board, door, call, id, marked }
}

describe("an automation's run at the door", () => {
	it("reads a run by the id AutomationRun answered: its state, each step's outcome, and why it stopped", () => {
		const { board, door, call, id, marked } = setUp()
		const queued = door.get({ run: id }, call).run
		assert.strictEqual(queued?.state, "queued")
		assert.deepStrictEqual(queued?.steps, [])
		assert.include(queued?.stepsUnread ?? "", "hasn't started")

		board.automations.startedHere(id, 1_800_000_001_000)
		board.automations.outputs.begin(id, "file", 1, 1_800_000_001_000)
		board.automations.outputs.finish(
			id,
			"file",
			1,
			1_800_000_001_050,
			{ refused: "NotFound", reason: "There is no project named Site." },
			true,
		)
		board.automations.ended(
			id,
			"failed",
			0,
			1_800_000_002_000,
			undefined,
			undefined,
			"There is no project named Site.",
		)
		const run = door.get({ run: id }, call).run
		assert.strictEqual(run?.state, "ended")
		assert.strictEqual(run?.ended, "failed")
		assert.strictEqual(run?.why, "There is no project named Site.")
		assert.strictEqual(run?.title, "File one")
		assert.strictEqual(run?.url, "https://app.example/automation/a1/run/1")
		assert.deepStrictEqual(
			run?.steps.map(({ step, outcome, failed }) => [step, outcome, failed]),
			[
				["file", "failed", "There is no project named Site."],
				["done", "not reached", undefined],
			],
		)
		// kira's own words: reading them marks nobody
		assert.isUndefined(run?.outside)
		assert.isFalse(marked())
	})

	it("says a step on the agent service, cut, as outside words when a page answered it", () => {
		const { board, door, call, id, marked } = setUp(asking)
		board.automations.sent("a1", "wf_1", board.automations.work().send[0]?.digest ?? "")
		board.automations.started(id, "host_1", 1_800_000_001_000)
		assert.strictEqual(board.automations.hostRunOf(id), "host_1")
		const read = [ranStep({ step: "look", output: "x".repeat(RUN_WORDS_MOST * 2), tookMs: 5 })]
		const run = door.get({ run: id }, call, undefined, read).run
		assert.strictEqual(run?.steps[0]?.output?.length, RUN_WORDS_MOST + 1)
		assert.strictEqual(run?.steps[0]?.kind, "web")
		assert.isTrue(run?.outside)
		assert.isTrue(marked())
		// the service that can't be read hides no more than the steps
		const unread = door.get({ run: id }, call, undefined, { unread: "Try again." }).run
		assert.strictEqual(unread?.state, "running")
		assert.strictEqual(unread?.stepsUnread, "Try again.")
	})

	it("lists an automation's newest runs only when asked, and refuses an id that is no run's", () => {
		const { door, call, id } = setUp()
		assert.isUndefined(door.get({ automation: "a1" }, call).automation?.runs)
		assert.deepStrictEqual(
			door.get({ automation: "a1", runs: true }, call).automation?.runs?.map((run) => run.id),
			[id],
		)
		const refusedBy = (given: Parameters<typeof door.get>[0]) => {
			const answer = answering(() => door.get(given, call))
			return Result.isFailure(answer) ? answer.failure.refused : "answered"
		}
		assert.strictEqual(refusedBy({ run: "a1.99" }), "NotFound")
		assert.strictEqual(refusedBy({ runs: true }), "BadInput")
		assert.strictEqual(refusedBy({ run: id, automation: "a1" }), "BadInput")
	})
})
