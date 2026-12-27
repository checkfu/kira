import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { questionOf } from "../src/Questions.ts"
import type { UsageBy } from "../src/Usage.ts"
import { periodOf } from "../src/Usage.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const NOW = Date.UTC(2026, 11, 20, 12)
const DAY = 24 * 60 * 60_000
const spent = { input: 70, output: 30, cached: 900, model: "big" }

/** One coding session, one bot's chat (Ben's with Ada's bot), one automation's run, one side question. */
const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1), true)
	sql.run(
		"INSERT INTO bots (id, client, owner, connected_at, connected) VALUES ('bot_a', 'kira', ?, 1, 1)",
		ADA,
	)
	const session = (id: string, by: string, bot: string | null = null) => {
		board.code.host(
			{ id, title: "A private title", prompt: "Fix it", model: "m" },
			person(by, 2),
			id,
		)
		sql.run("UPDATE code_sessions SET checkfu = ?, bot = ? WHERE id = ?", `host_${id}`, bot, id)
	}
	session("code_1", ADA)
	session("chat_1", BEN, "bot_a")
	session("run_1", ADA)
	board.costs.keep("code_1", [{ turn: 1, micros: 1_100_000, unpriced: 0, at: NOW, spent }])
	board.costs.keep("chat_1", [{ turn: 1, micros: 500_000, unpriced: 1, at: NOW - DAY, spent }])
	board.costs.keepSide("code_1", "title", { micros: 1000, unpriced: 0, at: NOW })
	sql.run(
		`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, dry, state, ended_how, created_at, started_at, ended_at)
		VALUES ('r1', 'auto_a', 1, 1, 'manual', 'r1', ?, 100, 0, 'ended', 'done', ?, ?, ?)`,
		BEN,
		NOW,
		NOW,
		NOW,
	)
	// the run worked in a session kira has turns of, and in one only the agent service has
	board.costs.keep("run_1", [{ turn: 1, micros: 300_000, unpriced: 0, at: NOW }])
	board.runSpends.most("r1", "host_run_1", 300_000)
	board.runSpends.most("r1", "elsewhere", 70_000)
	const read = (by: UsageBy, period: "month" | "last_month" | "7" = "month", as = ADA) =>
		board.usage({ period, by }, person(as, NOW))
	return { sql, board, read }
}

const micros = (cost: ReturnType<ReturnType<typeof setUp>["read"]>["whole"]["cost"]) =>
	cost === null || cost._tag === "NotKnown" ? 0 : cost.micros

describe("what the workspace used", () => {
	it("is the sum of its sessions, bots, runs and side questions, however it is split", () => {
		const { board, read } = setUp()
		const all = 1_100_000 + 500_000 + 1000 + 300_000 + 70_000
		for (const by of ["kind", "project", "bot", "person", "model", "automation"] as const) {
			const { whole, lines, days } = read(by)
			assert.deepStrictEqual(whole.cost, { _tag: "AtLeast", micros: all })
			assert.strictEqual(
				lines.reduce((sum, line) => sum + micros(line.cost), 0),
				all,
				by,
			)
			for (const count of ["input", "output", "cached", "uncounted", "unpriced"] as const) {
				assert.strictEqual(
					lines.reduce((sum, line) => sum + line[count], 0),
					whole[count],
					`${by} ${count}`,
				)
			}
			assert.closeTo(
				days.reduce((sum, { amount }) => sum + (amount ?? 0), 0),
				all / 1_000_000,
				1e-9,
			)
		}
		// a chart of the same comes to the same
		const [chart] = board.ask(questionOf({ view: "lake_spend", measure: { sum: "amount" } }), NOW)
		assert.strictEqual(chart?.value, all / 1_000_000)
	})

	it("says what each was for, whose it was, and never who chatted with a bot", () => {
		const { read } = setUp()
		const of = (by: UsageBy) => read(by).lines.map(({ id, cost }) => [id, micros(cost)])
		assert.deepStrictEqual(of("kind"), [
			["session", 1_100_000],
			["bot", 500_000],
			["automation", 370_000],
			["kira:title", 1000],
		])
		assert.deepStrictEqual(of("person"), [
			// the bot is Ada's, though it was Ben who wrote to it
			[ADA, 1_601_000],
			[BEN, 370_000],
		])
		assert.deepStrictEqual(of("bot"), [
			[null, 1_471_000],
			["bot_a", 500_000],
		])
	})

	it("gives a person's own plan its tokens and no price", () => {
		const { board, read } = setUp()
		board.costs.ownPlan("code_1", 2, NOW, { ...spent, model: "own" })
		const own = read("model").lines.find(({ id }) => id === "own")
		assert.deepInclude(own, { cost: null, input: 70, output: 30, ownPlan: 1, uncounted: 0 })
	})

	it("counts once what two runs spent in one session, for the run that was told first", () => {
		const { sql, board, read } = setUp()
		sql.run(
			`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, dry, state, ended_how, created_at, started_at, ended_at)
			VALUES ('r0', 'auto_b', 1, 1, 'manual', 'r0', ?, 100, 0, 'ended', 'done', ?, ?, ?)`,
			BEN,
			NOW,
			NOW,
			NOW,
		)
		board.runSpends.most("r0", "elsewhere", 70_000)
		const of = () => read("automation").lines.map(({ id, cost }) => [id, micros(cost)])
		assert.deepStrictEqual(of(), [
			[null, 1_601_000],
			["auto_a", 370_000],
		])
		// the most that was read of it is what it spent
		board.runSpends.most("r0", "elsewhere", 80_000)
		assert.deepStrictEqual(of(), [
			[null, 1_601_000],
			["auto_a", 300_000],
			["auto_b", 80_000],
		])
	})

	it("adds up each of the reader's own days, as a chart of the same does", () => {
		const { board } = setUp()
		// kept on the day before yesterday by UTC, and on a later day where it is already past midnight
		board.costs.keep("code_1", [
			{ turn: 3, micros: 20_000, unpriced: 0, at: NOW - 2 * DAY + 11.5 * 60 * 60_000 },
			{ turn: 4, micros: null, unpriced: 1, at: NOW - 5 * DAY },
		])
		for (const offset of [0, 60, -600]) {
			const { days } = board.usage({ period: "month", by: "model", offset }, person(ADA, NOW))
			assert.deepStrictEqual(
				days,
				board
					.ask(
						questionOf({
							view: "lake_spend",
							bucket: "day",
							measure: { sum: "amount" },
							order: "label",
						}),
						NOW,
						offset,
					)
					.map(({ label, value }) => ({ day: label ?? "", amount: value })),
			)
			assert.isAbove(days.length, 2)
		}
	})

	it("agrees with local spend charts across the end of daylight saving", () => {
		const { board } = setUp()
		const now = Date.UTC(2026, 11, 18)
		const zone = "America/New_York"
		for (const month of [9, 11]) {
			board.costs.keepSide("chat_1", "review", {
				micros: 250_000,
				unpriced: 0,
				at: Date.UTC(2026, month, 15, 4, 30),
			})
		}
		const read = board.usage({ period: "90", by: "bot", offset: -300, zone }, person(ADA, now))
		assert.deepStrictEqual(read.days, [
			{ day: "2026-10-15", amount: 0.25 },
			{ day: "2026-12-14", amount: 0.25 },
		])
		assert.deepStrictEqual(read.whole.cost, { _tag: "Known", micros: 500_000 })
	})

	it("keeps each review on its own local day and week across a rolling cutoff", () => {
		const { board } = setUp()
		const monday = Date.UTC(2027, 1, 8, 5)
		const offset = -5 * 60
		const later = monday + 30 * 60_000
		board.costs.keepSide("chat_1", "review", {
			micros: 250_000,
			unpriced: 0,
			at: monday - 30 * 60_000,
		})
		board.costs.keepSide("chat_1", "review", { micros: 50_000, unpriced: 0, at: later })
		board.costs.keepSide("chat_1", "review", { micros: null, unpriced: 1, at: later })

		const now = monday + 7 * DAY
		const usage = (period: "month" | "7") =>
			board.usage({ period, by: "bot", offset }, person(ADA, now))
		assert.deepStrictEqual(usage("month").days, [
			{ day: "2027-02-07", amount: 0.25 },
			{ day: "2027-02-08", amount: 0.05 },
		])
		const recent = usage("7").whole
		assert.deepStrictEqual(recent.cost, { _tag: "AtLeast", micros: 50_000 })
		assert.strictEqual(recent.unpriced, 1)
		assert.strictEqual(recent.uncounted, 2)
		assert.deepStrictEqual(board.costs.ofSide("bot_a", "review", monday), recent.cost)
		assert.deepStrictEqual(board.costs.ofBot("bot_a", monday), recent.cost)
		const reviews = questionOf({
			view: "lake_spend",
			filters: [{ column: "purpose", op: "eq", value: "review" }],
			measure: { sum: "amount" },
			bucket: "week",
			order: "label",
		})
		assert.deepStrictEqual(board.ask(reviews, now, offset), [
			{ label: "2027-W05", series: null, value: 0.25, unpriced: 0 },
			{ label: "2027-W06", series: null, value: 0.05, unpriced: 1 },
		])
	})

	it("keeps to its period", () => {
		const { board, read } = setUp()
		board.costs.keep("code_1", [
			{ turn: 9, micros: 7, unpriced: 0, at: Date.UTC(2026, 10, 30, 23, 59) },
		])
		assert.deepStrictEqual(read("kind", "last_month").whole.cost, { _tag: "Known", micros: 7 })
		assert.deepStrictEqual(periodOf("last_month", NOW), {
			from: Date.UTC(2026, 10, 1),
			to: Date.UTC(2026, 11, 1),
		})
	})
})
