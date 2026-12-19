import { assert, describe, it } from "vitest"
import { kept, OUTPUT_MOST } from "../src/AutomationOutputs.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A flow with no step that needs the agent service is run by kira: it has no twin there, its runs
// are kira's to start and follow, and what each step gave back is kept in a table of its own.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const flow: Definition = {
	trigger: { kind: "manual" },
	start: "file",
	steps: {
		file: { kind: "act", command: "IssueFile", input: { title: "Hi" }, next: "pause" },
		pause: { kind: "wait", seconds: 5, next: null },
	},
	bot: BOT,
	budget: 0,
}

const withAgent: Definition = {
	...flow,
	steps: {
		...flow.steps,
		pause: { kind: "wait", seconds: 5, next: "say" },
		say: { kind: "agent", prompt: "Hi", next: null },
	},
}

/** Run by hand, and admitted: the run's id. */
const runOnce = (board: ReturnType<typeof makeBoard>) => {
	const admitted = board.automations.runNow("a1", person(ADA, 6), "k1")
	assert.strictEqual(admitted.outcome, "admitted")
	return "run" in admitted ? admitted.run : ""
}

const setUp = (definition: Definition) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Local" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, definition, person(ADA, 4), "d1")
	assert.deepStrictEqual(saved.problems, [])
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on1")
	return { sql, board }
}

describe("a flow kira runs itself", () => {
	it("has no twin on the agent service, and its runs are kira's to start and follow", () => {
		const { board } = setUp(flow)
		assert.deepStrictEqual(
			board.automations.work().send.map((each) => each.id),
			[],
		)
		const queued = runOnce(board)
		const work = board.automations.work()
		assert.deepStrictEqual(work.start, [])
		assert.deepStrictEqual(
			work.local.map((each) => [each.run.id, each.life]),
			[[queued, { _tag: "Fresh" }]],
		)
		assert.isTrue(board.automations.startedHere(queued, 10))
		// told twice, it starts once
		assert.isFalse(board.automations.startedHere(queued, 11))
		assert.deepStrictEqual(
			board.automations.work().local.map((each) => [each.run.id, each.life]),
			[[queued, { _tag: "Going" }]],
		)
		assert.strictEqual(board.automations.run(queued)?.state, "running")
	})

	it("is said to be local in its glance, and one with an agent step is not", () => {
		assert.isTrue(
			setUp(flow)
				.board.automations.glances(1000)
				.find((each) => each.id === "a1")?.local,
		)
		assert.isFalse(
			setUp(withAgent)
				.board.automations.glances(1000)
				.find((each) => each.id === "a1")?.local,
		)
	})

	it("is sent as a twin as before when one of its steps needs an agent", () => {
		const { board } = setUp(withAgent)
		assert.deepStrictEqual(
			board.automations.work().send.map((each) => each.id),
			["a1"],
		)
	})

	it("keeps what each visit of a step gave back, open while it waits, and drops it with its run", () => {
		const { sql, board } = setUp(flow)
		const run = runOnce(board)
		const out = board.automations.outputs
		out.begin(run, "file", 1, 10)
		out.finish(run, "file", 1, 11, { key: "KIR-1" }, false)
		// told twice, one row, ended once
		out.begin(run, "file", 1, 12)
		out.finish(run, "file", 1, 13, { key: "other" }, false)
		out.begin(run, "pause", 1, 14, { until: 99 })
		assert.deepStrictEqual(
			out.list(run).map((each) => [each.step, each.output, each.failed, each.finishedAt]),
			[
				["file", '{"key":"KIR-1"}', false, 11],
				["pause", '{"until":99}', false, null],
			],
		)
		assert.strictEqual(out.open(run)?.step, "pause")
		out.finish(run, "pause", 1, 20, undefined, true)
		assert.isUndefined(out.open(run))
		assert.isTrue(out.list(run).at(1)?.failed)
		sql.run("DELETE FROM automation_runs WHERE id = ?", run)
		assert.deepStrictEqual(out.list(run), [])
	})

	it("cuts an output that is too long, and says so", () => {
		const text = kept({ text: "x".repeat(OUTPUT_MOST * 2) })
		assert.isAtMost(text?.length ?? 0, OUTPUT_MOST + 100)
		assert.include(text ?? "", '"cut":true')
		assert.strictEqual(kept(undefined), null)
	})
})
