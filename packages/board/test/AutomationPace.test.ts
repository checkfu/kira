import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import { ROOM, WAITING_MOST } from "../src/AutomationPace.ts"
import { Definition as DefinitionSchema } from "../src/Automations.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// How many of an automation's runs go at once, how many triggers wait, and what becomes of one
// that comes while it is busy. What a version leaves out is as it always was: Automations.test.ts
// holds that.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

/** How a definition paces itself, as somebody might write it. */
interface PaceWritten {
	readonly concurrency?: number
	readonly queueMost?: number
	readonly whenBusy?: string
}

const definition: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

/** One that is on and on the host, at this pace. */
const on = (pace: Pick<Definition, "concurrency" | "queueMost" | "whenBusy">) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.automations.create({ id: "a1", title: "Triage new issues" }, ada(3), "a1")
	const saved = made.automations.saveDraft("a1", 0, { ...definition, ...pace }, ada(11), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	return made
}
type Made = ReturnType<typeof on>

const comes = (made: Made, n: number) =>
	made.automations.admit(
		"a1",
		{
			key: `event:${n}`,
			cause: { kind: "event", type: "issue", record: "t1", field: "title" },
			outside: false,
		},
		100 + n,
	)
const slot = (made: Made, at: number) =>
	made.automations.admit(
		"a1",
		{ key: `slot:${at}`, cause: { kind: "schedule", slot: at }, outside: false },
		at,
	)
const starting = (made: Made) => made.automations.work().start.map(({ run }) => run.id)
const told = (made: Made) =>
	made.automations.triggers("a1").filter((each) => each.outcome !== "admitted")

const takes = (pace: PaceWritten) => Schema.is(DefinitionSchema)({ ...definition, ...pace })

describe("an automation's pace", () => {
	it("runs three at once when told to, and a fourth waits for one to end", () => {
		const made = on({ concurrency: 3 })
		for (const n of [1, 2, 3, 4, 5]) {
			assert.strictEqual(comes(made, n).outcome, "admitted")
		}
		assert.deepStrictEqual(starting(made), ["a1.1", "a1.2", "a1.3"])
		// one of them begun, the two beside it still may, and no fourth
		made.automations.started("a1.1", "run_1", 200)
		assert.deepStrictEqual(starting(made), ["a1.2", "a1.3"])
		made.automations.started("a1.2", "run_2", 201)
		made.automations.started("a1.3", "run_3", 202)
		assert.deepStrictEqual(starting(made), [])
		// one that waits on a person still goes
		made.automations.mirrored("a1.2", { waitingOn: "approve", spent: 0 }, 203)
		assert.deepStrictEqual(starting(made), [])
		made.automations.ended("a1.1", "done", 0, 204)
		assert.deepStrictEqual(starting(made), ["a1.4"])
	})

	it("tries one draft at a time all the same: the host holds one dry graph of it", () => {
		const made = on({ concurrency: 3 })
		made.automations.runNow("a1", ada(20), "t1", { dry: true })
		made.automations.runNow("a1", ada(21), "t2", { dry: true })
		const [twin] = made.automations.work().drySend
		assert.strictEqual(twin?.run, "a1.1")
		made.automations.drySent("a1", "dry_1", twin?.digest ?? "")
		assert.deepStrictEqual(starting(made), ["a1.1"])
		made.automations.started("a1.1", "run_1", 30)
		assert.deepStrictEqual(starting(made), [])
		made.automations.ended("a1.1", "done", 0, 31)
		assert.deepStrictEqual(starting(made), ["a1.2"])
	})

	it("gives a test one of the places, and lets a run that is no test have another", () => {
		const made = on({ concurrency: 2 })
		made.automations.runNow("a1", ada(20), "t1", { dry: true })
		made.automations.runNow("a1", ada(21), "r1")
		made.automations.runNow("a1", ada(22), "r2")
		const [twin] = made.automations.work().drySend
		made.automations.drySent("a1", "dry_1", twin?.digest ?? "")
		assert.deepStrictEqual(starting(made), ["a1.1", "a1.2"])
		made.automations.started("a1.1", "run_1", 30)
		made.automations.started("a1.2", "run_2", 31)
		assert.deepStrictEqual(starting(made), [])
		made.automations.ended("a1.1", "done", 0, 32)
		assert.deepStrictEqual(starting(made), ["a1.3"])
	})

	it("counts the same for runs kira runs itself", () => {
		const made = on({ concurrency: 3 })
		const waits: Definition = {
			...definition,
			trigger: { kind: "manual" },
			start: "rest",
			steps: { rest: { kind: "wait", seconds: 3600, next: null } },
			concurrency: 3,
		}
		const saved = made.automations.saveDraft("a1", 1, waits, ada(13), "d2")
		made.automations.turnOn("a1", 2, saved.digest, {}, ada(14), "on2")
		for (const n of [1, 2, 3, 4]) {
			made.automations.runNow("a1", ada(20 + n), `k${n}`)
		}
		const fresh = () =>
			made.automations
				.work()
				.local.filter((each) => each.life._tag === "Fresh")
				.map((each) => each.run.number)
		assert.deepStrictEqual(fresh(), [1, 2, 3])
		for (const n of [1, 2, 3]) {
			made.automations.startedHere(`a1.${n}`, 30)
		}
		assert.deepStrictEqual(fresh(), [])
		made.automations.ended("a1.2", "done", 0, 40)
		assert.deepStrictEqual(fresh(), [4])
	})

	it("reads the runs not over by their index, never every run there was", () => {
		const db = memory()
		makeBoard(db)
		const plan = rows(
			db,
			Schema.Struct({ detail: Schema.String }),
			`EXPLAIN QUERY PLAN SELECT run.id FROM automation_runs AS run
			JOIN automations ON automations.id = run.automation
			WHERE run.state = 'queued' AND ${ROOM}`,
		).map((each) => each.detail)
		for (const table of ["ahead", "tried"]) {
			assert.include(
				plan.find((detail) => detail.includes(` ${table} `)) ?? "",
				"automation_runs_state (state=? AND automation=?)",
				table,
			)
		}
	})

	it("takes one to five at once, and twenty to five hundred waiting", () => {
		assert.isTrue(takes({ concurrency: 5, queueMost: 500, whenBusy: "drop" }))
		for (const pace of [
			{ concurrency: 0 },
			{ concurrency: 6 },
			{ queueMost: 19 },
			{ queueMost: 501 },
			{ whenBusy: "wait" },
		]) {
			assert.isFalse(takes(pace), JSON.stringify(pace))
		}
	})

	it("retries only when none of its runs go, however many may", () => {
		const made = on({ concurrency: 3 })
		comes(made, 1)
		comes(made, 2)
		made.automations.started("a1.1", "run_1", 200)
		made.automations.started("a1.2", "run_2", 201)
		made.automations.ended("a1.1", "failed", 0, 202)
		try {
			made.automations.retry("a1.1", ada(203), "r1")
			assert.fail("a retry beside a run going")
		} catch (error) {
			assert.strictEqual(isRefused(error) ? error.tag : String(error), "NotAllowedHere")
		}
		made.automations.ended("a1.2", "done", 0, 204)
		assert.strictEqual(made.automations.retry("a1.1", ada(205), "r2"), "a1.3")
	})

	it("lets as many wait as its version says", () => {
		const made = on({ queueMost: 30 })
		for (let n = 1; n <= 30; n += 1) {
			assert.strictEqual(comes(made, n).outcome, "admitted", String(n))
		}
		assert.isAbove(30, WAITING_MOST)
		assert.deepStrictEqual(comes(made, 31), {
			outcome: "dropped",
			why: "30 triggers wait already.",
		})
	})

	it("keeps one of a schedule's times while the agent service takes none, not one for each", () => {
		const made = on({})
		assert.strictEqual(slot(made, 1000).outcome, "admitted")
		assert.deepStrictEqual(
			[2000, 3000, 4000].map((at) => slot(made, at).outcome),
			["skipped", "skipped", "skipped"],
		)
		assert.lengthOf(made.automations.work().start, 1)
	})

	it("queue: a schedule's time that comes during a run waits its turn", () => {
		const made = on({ whenBusy: "queue" })
		slot(made, 1000)
		made.automations.started("a1.1", "run_1", 1001)
		assert.strictEqual(slot(made, 2000).outcome, "admitted")
	})

	it("skip and drop: none waits, and a run a person asks for still does", () => {
		for (const whenBusy of ["skip", "drop"] as const) {
			const made = on({ concurrency: 2, whenBusy })
			const outcome = whenBusy === "skip" ? "skipped" : "dropped"
			assert.strictEqual(comes(made, 1).outcome, "admitted")
			assert.strictEqual(comes(made, 2).outcome, "admitted")
			// before either has begun, both places are taken
			assert.strictEqual(comes(made, 3).outcome, outcome)
			made.automations.started("a1.1", "run_1", 200)
			assert.strictEqual(comes(made, 4).outcome, outcome)
			assert.strictEqual(told(made).length, 2)
			assert.strictEqual(made.automations.runNow("a1", ada(201), "h1").outcome, "admitted")
			made.automations.ended("a1.1", "done", 0, 202)
			made.automations.ended("a1.2", "done", 0, 203)
			made.automations.ended("a1.3", "done", 0, 204)
			assert.strictEqual(comes(made, 5).outcome, "admitted")
		}
	})
})
