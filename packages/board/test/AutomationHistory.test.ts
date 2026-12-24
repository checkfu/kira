import { assert, describe, it } from "vitest"
import { ROWS_FOR, RUNS_WHOLE, STEPS_FOR } from "../src/AutomationHistory.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { questionOf } from "../src/Questions.ts"
import type { QuestionAsked } from "../src/Questions.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A busy automation does not fill the workspace: past its newest runs, old ones lose their steps
// and then their rows, and no chart says anything else for it.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Ten to midnight in India, whose days begin on the half hour. */
const START = Date.UTC(2026, 5, 1, 18, 20)
const INDIA = 330
const ada = (at: number) => person(ADA, at)

const flow: Definition = {
	trigger: { kind: "manual" },
	start: "wait",
	steps: { wait: { kind: "wait", seconds: 1, next: null } },
	bot: BOT,
	budget: 100,
}

/** An automation that ran `count` times, seven minutes apart: every third failed, every fifth a try. */
const busy = (count: number) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.automations.create({ id: "a1", title: "Busy" }, ada(3), "a1")
	const saved = board.automations.saveDraft("a1", 0, flow, ada(4), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
	for (let n = 1; n <= count; n += 1) {
		const at = START + n * 7 * MINUTE
		sql.run(
			`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person,
				budget, dry, state, ended_how, created_at, started_at, ended_at)
			VALUES (?, 'a1', ?, 1, '{"kind":"manual"}', ?, ?, 100, ?, 'ended', ?, ?, ?, ?)`,
			`a1.${n}`,
			n,
			`k${n}`,
			ADA,
			n % 5 === 0 ? 1 : 0,
			n % 3 === 0 ? "failed" : "done",
			at,
			// one in eleven ended before it started
			n % 11 === 0 ? null : at,
			at + n * 10,
		)
		sql.run(
			`INSERT INTO automation_step_outputs (run, step, visit, output, started_at, finished_at)
			VALUES (?, 'wait', 1, '{"ok":true}', ?, ?)`,
			`a1.${n}`,
			at,
			at + n * 10,
		)
	}
	sql.run("UPDATE automations SET runs = ? WHERE id = 'a1'", count)
	const { history } = board.automations
	/** Every pass there is to make from then on, until the next is a day off. */
	const tidy = (at: number) => {
		let now = at
		let passes = 0
		do {
			history.tend(now)
			passes += 1
			now = history.nextDue(now) ?? Number.NaN
		} while (now < at + DAY / 2)
		return passes
	}
	const kept = (run: number) => board.automations.run(`a1.${run}`) !== undefined
	const outputs = (run: number) => board.automations.outputs.list(`a1.${run}`).length
	return { sql, board, tidy, kept, outputs }
}

const wordsOf = (work: () => unknown): string => {
	try {
		work()
	} catch (error) {
		if (isRefused(error)) {
			return error.message
		}
		throw error
	}
	return "not refused"
}

describe("the runs of a busy automation", () => {
	const COUNT = 1601
	const OLD = COUNT - RUNS_WHOLE

	it("lose their steps, then their rows, and the charts say what they said", () => {
		const { sql, board, tidy, kept, outputs } = busy(COUNT)
		const now = START + COUNT * 7 * MINUTE
		const asked: ReadonlyArray<QuestionAsked> = [
			{ view: "lake_runs" },
			{ view: "lake_runs", bucket: "day", group: "state", order: "label", limit: 1000 },
			{ view: "lake_runs", bucket: "week", order: "label" },
			{ view: "lake_runs", bucket: "day", measure: { sum: "seconds" }, order: "label" },
			{ view: "lake_runs", group: "state", measure: { avg: "seconds" }, order: "label" },
			{ view: "lake_runs", filters: [{ column: "state", op: "eq", value: "failed" }] },
		]
		const charts = () =>
			[0, INDIA, -480].map((offset) =>
				asked.map((each) => board.ask(questionOf(each), now, offset)),
			)
		const before = charts()

		// a month on: steps gone, rows and what they say still there
		tidy(now + STEPS_FOR + DAY)
		assert.deepStrictEqual(
			[outputs(1), outputs(OLD), outputs(OLD + 1), outputs(COUNT)],
			[0, 0, 1, 1],
		)
		assert.isTrue(kept(1))
		assert.isFalse(board.automations.runRead("a1.1").stepsKept)
		assert.isTrue(board.automations.runRead(`a1.${COUNT}`).stepsKept)
		assert.deepStrictEqual(charts(), before)

		// three months on: only the newest have a row, and those are whole
		const passes = tidy(now + ROWS_FOR + DAY)
		assert.strictEqual(passes, 3)
		assert.deepStrictEqual(
			[kept(1), kept(OLD), kept(OLD + 1), kept(COUNT)],
			[false, false, true, true],
		)
		assert.strictEqual(outputs(OLD + 1), 1)
		assert.deepStrictEqual(charts(), before)

		// passes again find nothing, and a purge takes the totals with it
		tidy(now + ROWS_FOR + 3 * DAY)
		assert.deepStrictEqual(charts(), before)
		sql.run("DELETE FROM automations WHERE id = 'a1'")
		assert.deepStrictEqual(board.ask(questionOf({ view: "lake_runs" }), now), [
			{ label: null, series: null, value: 0, unpriced: 0 },
		])
	})

	it("are not looked at while no automation has run more often than is kept whole", () => {
		const { board } = busy(3)
		assert.isNull(board.automations.history.nextDue(START))
	})

	it("stay while something needs them", () => {
		const { sql, board, tidy, kept, outputs } = busy(RUNS_WHOLE + 20)
		// one cost money, one changed an issue, one is retried by a run that waits, one was started by it
		sql.run("UPDATE automation_runs SET spent = 5 WHERE id = 'a1.1'")
		board.issues.file({ id: "i1", title: "One" }, ada(6), "i1")
		sql.run("UPDATE changes SET via_run = 'a1.2' WHERE type = 'issue'")
		const going = RUNS_WHOLE + 20
		sql.run(
			`UPDATE automation_runs SET state = 'waiting', ended_how = NULL, ended_at = NULL,
				had_from = '{"_tag":"Retry","of":"a1.3"}' WHERE id = ?`,
			`a1.${going}`,
		)
		sql.run(
			"UPDATE automation_runs SET cause = ? WHERE id = 'a1.4'",
			JSON.stringify({ kind: "run", run: `a1.${going}` }),
		)
		tidy(START + ROWS_FOR + 30 * DAY)
		assert.deepStrictEqual([1, 2, 3, 4, 5].map(kept), [true, true, true, true, false])
		assert.deepStrictEqual([1, 2, 3, 4].map(outputs), [0, 0, 1, 1])
	})

	it("say their steps are gone, and are run again from the start, not retried", () => {
		const { board, tidy } = busy(RUNS_WHOLE + 20)
		const now = START + STEPS_FOR + 30 * DAY
		tidy(now)
		assert.strictEqual(
			wordsOf(() => board.automations.traced("a1.3")),
			"The steps of this run are no longer kept.",
		)
		assert.include(
			wordsOf(() => board.automations.retry("a1.3", ada(now), "again")),
			"Run it again from the start",
		)
		assert.strictEqual(board.automations.runAgain("a1.3", ada(now), "again").outcome, "admitted")
	})
})
