import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { columnsIn, questionOf } from "../src/Questions.ts"
import type { QuestionAsked } from "../src/Questions.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a chart may ask of beside what is there now: when work was finished, how automations' runs
// went, and what models cost. Each total is checked against what the page it sums up says.

const ADA = "ada@example.com"
const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2026, 11, 20, 12)
const ada = (at: number): Actor => person(ADA, at)

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	const ask = (asked: QuestionAsked) =>
		board.ask(questionOf(asked), NOW).map(({ label, series, value, unpriced }) => ({
			label,
			...(series === null ? {} : { series }),
			value,
			...(unpriced === 0 ? {} : { unpriced }),
		}))
	/** A run of an automation, as the runner leaves it. */
	const run = (
		id: string,
		automation: string,
		number: number,
		more: { how?: string; seconds?: number; dry?: boolean; at?: number } = {},
	) => {
		const at = more.at ?? NOW
		sql.run(
			`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, dry, state, ended_how, created_at, started_at, ended_at)
			VALUES (?, ?, ?, 1, 'manual', ?, ?, 100, ?, ?, ?, ?, ?, ?)`,
			id,
			automation,
			number,
			id,
			ADA,
			more.dry === true ? 1 : 0,
			more.how === undefined ? "running" : "ended",
			more.how ?? null,
			at,
			at,
			more.how === undefined ? null : at + (more.seconds ?? 1) * 1000,
		)
	}
	/** A coding session, or a bot's chat, that the agent service knows by an id of its own. */
	const session = (id: string, bot: string | null = null) => {
		board.code.host({ id, title: "A private title", prompt: "Fix it", model: "m" }, ada(2), id)
		sql.run("UPDATE code_sessions SET checkfu = ?, bot = ? WHERE id = ?", `host_${id}`, bot, id)
	}
	return { sql, board, ask, run, session }
}

describe("when an issue was finished", () => {
	const finished = { view: "lake_issues", bucket: "day", when: "finished_at" } as const

	it("keeps the week that crosses New Year one week", () => {
		const { board, ask } = setUp()
		// Monday 28 December, Friday 1 January, and the Monday after
		for (const [n, at] of [
			Date.UTC(2026, 11, 28, 12),
			Date.UTC(2027, 0, 1, 12),
			Date.UTC(2027, 0, 4, 12),
		].entries()) {
			board.issues.file({ id: `n${n}`, title: "One", status: "done" }, ada(at), `new-year-${n}`)
		}
		assert.deepStrictEqual(ask({ ...finished, bucket: "week", order: "label" }), [
			{ label: "2026-W53", value: 2 },
			{ label: "2027-W01", value: 1 },
		])
	})

	it("follows one that is finished, reopened and finished again", () => {
		const { board, ask } = setUp()
		const move = (was: string, to: string, at: number) =>
			board.issues.edit("a", "status", was, to, ada(at), `${to}:${at}`)
		board.issues.file({ id: "a", title: "One" }, ada(NOW - 9 * DAY), "k1")
		assert.deepStrictEqual(ask(finished), [])
		move("backlog", "done", NOW - 6 * DAY)
		assert.deepStrictEqual(ask(finished), [{ label: "2026-12-14", value: 1 }])
		move("done", "todo", NOW - 5 * DAY)
		assert.deepStrictEqual(ask(finished), [])
		move("todo", "done", NOW - 2 * DAY)
		assert.deepStrictEqual(ask(finished), [{ label: "2026-12-18", value: 1 }])
		// a change to something else leaves it
		board.issues.edit("a", "priority", "none", "high", ada(NOW), "p")
		assert.deepStrictEqual(ask(finished), [{ label: "2026-12-18", value: 1 }])
	})

	it("is when it was filed for one filed as done, and not known for one an import brought in done", () => {
		const { board, ask } = setUp()
		board.issues.file({ id: "a", title: "One", status: "done" }, ada(NOW - 3 * DAY), "k1")
		board.issues.import(
			{ id: "b", title: "Two", status: "done", filedAt: 5 },
			{ ...ada(NOW), door: "import" },
			"k2",
		)
		assert.deepStrictEqual(ask(finished), [{ label: "2026-12-17", value: 1 }])
		assert.deepStrictEqual(
			ask({ view: "lake_issues", filters: [{ column: "status", op: "eq", value: "done" }] }),
			[{ label: null, value: 2 }],
		)
	})

	it("is one of the columns a queue may ask by, with the estimate as a form writes it", () => {
		const { board, ask } = setUp()
		board.issues.file({ id: "a", title: "One", estimate: 3 }, ada(NOW), "k1")
		board.issues.file({ id: "b", title: "Two", estimate: 5 }, ada(NOW), "k2")
		assert.deepStrictEqual(
			ask({ view: "lake_issues", filters: [{ column: "estimate", op: "eq", value: "3" }] }),
			[{ label: null, value: 1 }],
		)
		assert.deepStrictEqual(ask({ view: "lake_issues", measure: { sum: "estimate" } }), [
			{ label: null, value: 8 },
		])
	})

	it("counts a due day as that day wherever it is asked from", () => {
		const { board } = setUp()
		board.issues.file({ id: "a", title: "One" }, ada(NOW), "k1")
		board.issues.edit("a", "due", null, 20_261_224, ada(NOW), "d")
		const due = questionOf({ view: "lake_issues", bucket: "day", when: "due" })
		for (const offset of [-11 * 60, 0, 13 * 60]) {
			assert.deepStrictEqual(
				board.ask(due, NOW, offset).map(({ label }) => label),
				["2026-12-24"],
			)
		}
	})
})

describe("automations' runs", () => {
	it("are counted by how they went, tests left out, with how long each took", () => {
		const { ask, run } = setUp()
		run("r1", "auto_a", 1, { how: "failed", seconds: 10 })
		run("r2", "auto_a", 2, { how: "failed", seconds: 20 })
		run("r3", "auto_a", 3, { how: "done", seconds: 60 })
		run("r4", "auto_b", 1, { how: "failed", seconds: 1 })
		run("r5", "auto_b", 2, { how: "failed", dry: true })
		run("r6", "auto_b", 3)
		assert.deepStrictEqual(
			ask({
				view: "lake_runs",
				group: "automation",
				filters: [{ column: "state", op: "eq", value: "failed" }],
			}),
			[
				{ label: "auto_a", value: 2 },
				{ label: "auto_b", value: 1 },
			],
		)
		assert.deepStrictEqual(
			ask({ view: "lake_runs", group: "state", measure: { avg: "seconds" }, order: "label" }),
			[
				{ label: "done", value: 60 },
				{ label: "failed", value: 10.333333 },
				// one still going has no length yet: not zero
				{ label: "running", value: null },
			],
		)
	})
})

describe("what models cost", () => {
	const spend = { view: "lake_spend", measure: { sum: "amount" } } as const

	it("comes to what the sessions' pages say, each thing once", () => {
		const { sql, board, ask, run, session } = setUp()
		session("code_1")
		session("chat_1", "bot_a")
		session("chat_2", "bot_a")
		board.costs.keep("code_1", [
			{ turn: 1, micros: 1_100_000, unpriced: 0, at: NOW },
			{ turn: 2, micros: 200_000, unpriced: 0, at: NOW },
		])
		board.costs.keep("chat_1", [{ turn: 1, micros: 500_000, unpriced: 0, at: NOW }])
		board.costs.keepSide("code_1", "title", { micros: 1000, unpriced: 0, at: NOW })
		// a run worked in chat_2, whose turns are here, and in a session only the agent service has;
		// a second run went on in both
		run("r1", "auto_a", 1, { how: "done" })
		run("r2", "auto_a", 2, { how: "done" })
		board.costs.keep("chat_2", [{ turn: 1, micros: 300_000, unpriced: 0, at: NOW }])
		board.runSpends.most("r1", "host_chat_2", 250_000)
		board.runSpends.most("r2", "host_chat_2", 300_000)
		board.runSpends.most("r1", "elsewhere", 40_000)
		board.runSpends.most("r2", "elsewhere", 70_000)

		assert.deepStrictEqual(ask({ ...spend, group: "kind" }), [
			{ label: "session", value: 1.3 },
			{ label: "bot", value: 0.5 },
			{ label: "automation", value: 0.37 },
			{ label: "kira", value: 0.001 },
		])
		assert.deepStrictEqual(ask({ ...spend, bucket: "day" }), [
			{ label: "2026-12-20", value: 2.171 },
		])
		assert.deepStrictEqual(
			ask({
				...spend,
				group: "automation",
				filters: [{ column: "automation", op: "ne", value: null }],
			}),
			[{ label: "auto_a", value: 0.37 }],
		)
		// the pages': each session's own cost, and what was spent where there is no session here
		const pages = ["code_1", "chat_1", "chat_2"].map((id) => {
			const cost = board.costs.of(id)
			return cost._tag === "Known" ? cost.micros : 0
		})
		assert.strictEqual(
			pages.reduce((sum, micros) => sum + micros, 70_000),
			2_171_000,
		)
		// the index a turn's run is found by is used: this is asked of every turn there is
		const plan = JSON.stringify(sql.all("EXPLAIN QUERY PLAN SELECT SUM(amount) FROM lake_spend"))
		assert.include(plan, "automation_run_spends_session")
	})

	it("stays what it was when a session is deleted, and names nothing of it", () => {
		const { sql, board, ask, run, session } = setUp()
		session("code_1")
		session("code_2")
		const spent = { input: 70, output: 30, cached: 900, model: "big" }
		board.costs.keep("code_1", [
			{ turn: 1, micros: 1_100_000, unpriced: 0, at: NOW, spent },
			{ turn: 2, micros: null, unpriced: 2, at: NOW, spent },
		])
		board.costs.keepSide("code_1", "title", { micros: 1000, unpriced: 0, at: NOW })
		// a run worked in the other: its spend is not counted beside its turns, before or after
		run("r1", "auto_a", 1, { how: "done" })
		board.costs.keep("code_2", [{ turn: 1, micros: 300_000, unpriced: 0, at: NOW, spent }])
		board.runSpends.most("r1", "host_code_2", 300_000)
		const all = () =>
			["kind", "model", "person", "automation", "purpose", "billed"].map((group) =>
				ask({ ...spend, group, order: "label" }),
			)
		const before = all()
		for (const id of ["code_1", "code_2"]) {
			board.code.edit(id, "archived", false, true, ada(NOW), `put-away-${id}`)
			board.code.purge(id, ada(NOW), `gone-${id}`)
		}
		assert.deepStrictEqual(sql.all("SELECT 1 FROM code_turn_costs"), [])
		assert.deepStrictEqual(all(), before)
		const kept = JSON.stringify(sql.all("SELECT * FROM deleted_costs"))
		for (const word of ["private title", "Fix it"]) {
			assert.notInclude(kept, word)
		}
	})

	it("is not zero where no price was given, and says how many requests had none", () => {
		const { board, ask, run, session } = setUp()
		session("code_1")
		session("code_2")
		session("code_3")
		const spent = { input: 70, output: 30, cached: 900, model: "big" }
		board.costs.keep("code_1", [
			{ turn: 1, micros: 200_000, unpriced: 0, at: NOW, spent },
			{ turn: 2, micros: null, unpriced: 2, at: NOW, spent: { ...spent, model: "small" } },
		])
		board.costs.ownPlan("code_3", 1, NOW, { ...spent, model: "own" })
		// a run's session that could never be read
		run("r1", "auto_a", 1, { how: "failed" })
		board.runSpends.most("r1", "elsewhere", 0)
		assert.deepStrictEqual(ask({ ...spend, group: "model", order: "label" }), [
			{ label: null, value: null, unpriced: 1 },
			{ label: "big", value: 0.2 },
			{ label: "own", value: null },
			{ label: "small", value: null, unpriced: 2 },
		])
		assert.deepStrictEqual(ask(spend), [{ label: null, value: 0.2, unpriced: 3 }])
		// on a person's own plan there is no amount, and its tokens are counted
		assert.deepStrictEqual(
			ask({ view: "lake_spend", group: "billed", measure: { sum: "output_tokens" } }),
			[
				{ label: "workspace", value: 60 },
				{ label: "own_plan", value: 30 },
			],
		)
	})

	it("names no session or title, nor who chats with a bot: what it cost is the bot's person's", () => {
		const { sql, board, session } = setUp()
		session("chat_1", "bot_a")
		board.costs.keep("chat_1", [{ turn: 1, micros: 5, unpriced: 0, at: NOW }])
		const row = JSON.stringify(sql.all("SELECT * FROM lake_spend"))
		for (const word of ["chat_1", ADA, "private title", "Fix it"]) {
			assert.notInclude(row, word)
		}
		assert.deepStrictEqual(
			columnsIn("lake_spend").map(([column]) => column),
			[
				"kind",
				"purpose",
				"project",
				"automation",
				"bot",
				"person",
				"model",
				"billed",
				"amount",
				"input_tokens",
				"output_tokens",
				"cached_tokens",
				"at",
			],
		)
	})
})
