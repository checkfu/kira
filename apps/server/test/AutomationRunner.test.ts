import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { makeAutomationRunner, spentOf } from "../src/AutomationRunner.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { CheckfuRun } from "../src/Checkfu.ts"

// Automations run on Checkfu: the runner sends the live version, starts runs with their own id as
// the idempotency key, and mirrors them until they end, stopping one past its budget.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	let depth = 0
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => {
			depth += 1
			try {
				return work()
			} finally {
				depth -= 1
			}
		},
	}
}

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday.", next: null } },
	bot: BOT,
	budget: 10,
}

/** A board with one automation on, and a Checkfu that keeps what it was asked and answers as told. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Morning" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, morning, person(ADA, 4), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
	const asked: Array<string> = []
	const runs = new Map<string, CheckfuRun>()
	let refuseStart = false
	const checkfu = {
		twin: (options: { readonly kiraId: string; readonly checkfuId: string | null }) =>
			Effect.sync(() => {
				asked.push(`twin ${options.kiraId} ${options.checkfuId ?? "new"}`)
				return "aut_1"
			}),
		runAutomation: (checkfuId: string, run: string, input: unknown) =>
			refuseStart
				? Effect.fail(new CheckfuError({ status: 400, message: "bad input" }))
				: Effect.sync(() => {
						asked.push(`run ${checkfuId} ${run} ${JSON.stringify(input)}`)
						runs.set(`cr_${run}`, { id: `cr_${run}`, status: "running", steps: [] })
						return `cr_${run}`
					}),
		automationRun: (checkfuRun: string) =>
			Effect.sync(() => runs.get(checkfuRun) ?? { id: checkfuRun, status: "running", steps: [] }),
		cancelRun: (checkfuRun: string) =>
			Effect.sync(() => {
				asked.push(`cancel ${checkfuRun}`)
			}),
	}
	let clock = 100
	const runner = makeAutomationRunner(board, checkfu, () => (clock += 1))
	return {
		board,
		runner,
		asked,
		runs,
		refuse: () => void (refuseStart = true),
	}
}

describe("running automations on Checkfu", () => {
	it.effect("sends it, starts its run keyed by the run's id, and mirrors it to its end", () =>
		Effect.gen(function* () {
			const { board, runner, asked, runs } = setUp()
			// just turned on: Checkfu lacks it, so it is sent at once, before any run
			assert.strictEqual(runner.nextDue(50), 50)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			assert.deepStrictEqual(asked, [
				"twin a1 new",
				'run aut_1 a1.1 {"run":"a1.1","automation":"a1","cause":{"kind":"manual"},"for":"ada@example.com"}',
			])
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			// going: read again soon
			assert.strictEqual(runner.nextDue(50), 50 + 15_000)
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "waiting",
				wait: { node: "summarize", kind: "approval" },
				steps: [],
			})
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "waiting")
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "succeeded",
				steps: [{ node: "summarize", input_tokens: 20_000 }],
			})
			yield* runner.pass
			const ended = board.automations.run("a1.1")
			assert.deepStrictEqual([ended?.state, ended?.endedHow, ended?.spent], ["ended", "done", 6])
			assert.strictEqual(runner.nextDue(50), null)
			// sent once: the same digest is never sent again
			assert.strictEqual(asked.filter((line) => line.startsWith("twin")).length, 1)
		}),
	)

	it.effect("stops a run past its budget, and one whose automation was turned off", () =>
		Effect.gen(function* () {
			const { board, runner, asked, runs } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "running",
				steps: [{ node: "summarize", input_tokens: 40_000 }],
			})
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.1")
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "over_budget")
			board.automations.runNow("a1", person(ADA, 11), "k2")
			yield* runner.pass
			board.automations.turnOff("a1", person(ADA, 12), "off")
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.2")
			assert.strictEqual(board.automations.run("a1.2")?.endedHow, "stopped")
		}),
	)

	it.effect("fails a run Checkfu refuses outright", () =>
		Effect.gen(function* () {
			const { board, runner, refuse } = setUp()
			refuse()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "failed"])
			assert.strictEqual(board.automations.get("a1")?.on, true)
		}),
	)

	it("counts input tokens at the stated rate, rounded up", () => {
		assert.strictEqual(spentOf({ id: "r", status: "running", steps: [] }), 0)
		assert.strictEqual(
			spentOf({
				id: "r",
				status: "running",
				steps: [
					{ node: "a", input_tokens: 1 },
					{ node: "b", guard: { input_tokens: 1_000_000 } },
				],
			}),
			301,
		)
	})
})
