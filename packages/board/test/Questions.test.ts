import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { TABLES } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { compile, MOST_ROWS } from "../src/Questions.ts"
import type { Question } from "../src/Questions.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Saved questions and dashboards. A question is never SQL: it names a view of the lake, filters on
// that view's own columns, a group or a bucket and a measure, and the board compiles it to one
// SELECT whose every value is bound. SavedQuestionsAreBounded: at most 1,000 rows, of a fixed view.

const ADA = "ada@example.com"
const DAY = 24 * 60 * 60_000
const NOW = 1_800_000_000_000

const question = (more: Partial<Question> = {}): Question => ({
	view: "lake_issues",
	filters: [],
	measure: { count: true },
	order: "value_desc",
	limit: 100,
	shape: "bar",
	...more,
})

const tagOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

/** What compiling a value as a question refuses, or "ran". */
const refusedFor = (given: unknown) =>
	tagOf(() => {
		compile(given, NOW)
	})

const ada = (at: number): Actor => person(ADA, at)

/** One value a question's "in" filter may hold, then forty-nine others: fifty in all. */
const many = (first: string) => [
	first,
	...Array.from({ length: 49 }, (_, index) => `other ${index}`),
]

describe("saved questions", () => {
	it("read only tables the workspace still writes", () => {
		const sql = memory()
		makeBoard(sql)
		const views = rows(
			sql,
			Schema.Struct({ name: Schema.String, sql: Schema.String }),
			"SELECT name, sql FROM sqlite_master WHERE type = 'view' AND name GLOB 'lake_*'",
		)
		assert.isNotEmpty(views)
		const kept: ReadonlyArray<string> = TABLES
		for (const view of views) {
			const read = [...view.sql.matchAll(/\b(?:FROM|JOIN) (\w+)/gu)].map(([, table]) => table ?? "")
			assert.isTrue(
				read.length > 0 && read.every((table) => kept.includes(table)),
				`${view.name} reads ${read.join(", ")}`,
			)
		}
	})

	it("on a source that is gone still read, and the rest of the dashboard with them", () => {
		const made = board()
		made.dashboards.create(
			{
				id: "dash",
				title: "Work",
				charts: [
					{ title: "Errors", question: question({ view: "lake_error_counts", group: "source" }) },
					{ title: "Issues", question: question() },
				],
			},
			ada(2),
			"k1",
		)
		const dash = made.dashboards.get("dash")
		assert.isDefined(dash)
		const answered = dash === undefined ? [] : made.dashboards.answered(dash, NOW)
		assert.deepStrictEqual(
			answered.map(({ failed }) => failed),
			["This source is no longer available.", null],
		)
	})

	it("refuse an unknown view, an unknown column, a bad op and more than a thousand rows", () => {
		assert.strictEqual(refusedFor({ ...question(), view: "issues" }), "BadInput")
		assert.strictEqual(refusedFor(question({ group: "title" })), "BadInput")
		assert.strictEqual(
			refusedFor({ ...question(), filters: [{ column: "status", op: "like", value: "%" }] }),
			"BadInput",
		)
		assert.strictEqual(
			refusedFor(question({ filters: [{ column: "description", op: "eq", value: "x" }] })),
			"BadInput",
		)
		assert.strictEqual(refusedFor(question({ limit: MOST_ROWS + 1 })), "BadInput")
		// a sum of a column that is no number, and since on one that is no time
		assert.strictEqual(refusedFor(question({ measure: { sum: "status" } })), "BadInput")
		assert.strictEqual(
			refusedFor(question({ filters: [{ column: "status", op: "since", value: 7 }] })),
			"BadInput",
		)
	})

	it("bind every value a person typed: none of it is SQL", () => {
		const { query, binds } = compile(
			question({
				filters: [
					{ column: "status", op: "eq", value: "todo'; DROP TABLE issues; --" },
					{ column: "priority", op: "in", value: ["high", "urgent"] },
				],
				group: "assignee",
			}),
			NOW,
		)
		assert.notInclude(query, "DROP")
		assert.deepStrictEqual(binds, [
			"todo'; DROP TABLE issues; --",
			JSON.stringify(["high", "urgent"]),
			100,
		])
	})

	// a deployed board binds at most 100 values in one statement: the most a question may send
	// (10 filters of 50 values) is one bound value a filter
	it("answer the most values a question may send in one statement", () => {
		const made = board()
		made.issues.file({ id: "a", title: "One", priority: "high" }, ada(NOW - DAY), "k1")
		const filters = Array.from({ length: 10 }, (_, index) => ({
			column: index % 2 === 0 ? "priority" : "status",
			op: "in" as const,
			value: many(index % 2 === 0 ? "high" : "backlog"),
		}))
		assert.deepStrictEqual(
			made.ask(question({ filters, shape: "number" }), NOW).map((row) => row.value),
			[1],
		)
	})

	// SEEN 2026-12-19 (KIR-1287): a chart drawn as a number showed its first group or first day
	it("answer a number as one figure for the whole, whatever it would split by", () => {
		const made = board()
		made.issues.file({ id: "a", title: "One", priority: "high" }, ada(NOW - 2 * DAY), "k1")
		made.issues.file({ id: "b", title: "Two" }, ada(NOW - DAY), "k2")
		made.issues.file({ id: "c", title: "Three" }, ada(NOW - DAY), "k3")
		const split = question({ group: "priority", bucket: "day", shape: "number" })
		assert.deepStrictEqual(
			made.ask(split, NOW).map((row) => [row.label, row.series, row.value]),
			[[null, null, 3]],
		)
		assert.strictEqual(made.ask({ ...split, shape: "bar" }, NOW).length, 2)
	})

	it("count a day as the asker's own day: 07:30 on the 19th in UTC is the 18th eight hours west", () => {
		const made = board()
		const at = Date.UTC(2026, 11, 19, 7, 30)
		made.issues.file({ id: "a", title: "One" }, ada(at), "k1")
		const day = question({ bucket: "day", order: "label" })
		assert.deepStrictEqual(
			made.ask(day, at + DAY).map((row) => row.label),
			["2026-12-19"],
		)
		assert.deepStrictEqual(
			made.ask(day, at + DAY, -8 * 60).map((row) => row.label),
			["2026-12-18"],
		)
	})

	it("groups instants by their own local days and ISO weeks, preserving fixed offsets and due dates", () => {
		const made = board()
		const now = Date.UTC(2026, 11, 27)
		for (const [i, at] of [
			Date.UTC(2026, 0, 13, 4, 30),
			Date.UTC(2026, 6, 13, 4, 30),
			Date.UTC(2026, 6, 13, 5, 30),
			Date.UTC(2026, 11, 13, 4, 30),
		].entries()) {
			made.issues.file({ id: `i${i}`, title: "One", due: 20_260_713 }, ada(at), `f${i}`)
		}
		const zone = "America/New_York"
		const day = question({ bucket: "day", order: "label" })
		const week = question({ bucket: "week", order: "label" })
		const dash = made.dashboards.create(
			{ id: "dash", title: "Local", charts: [{ title: "Issues", question: week }] },
			ada(now),
			"dash",
		)
		assert.deepStrictEqual(
			made.ask(day, now, -300).map((r) => r.label),
			["2026-01-12", "2026-07-12", "2026-07-13", "2026-12-12"],
		)
		assert.deepStrictEqual(
			made.ask(day, now, -300, zone).map((r) => [r.label, r.value]),
			[
				["2026-01-12", 1],
				["2026-07-13", 2],
				["2026-12-12", 1],
			],
		)
		assert.deepStrictEqual(
			made.dashboards.answered(dash, now, -300, zone)[0]?.answers.map((r) => [r.label, r.value]),
			[
				["2026-W03", 1],
				["2026-W29", 2],
				["2026-W50", 1],
			],
		)
		assert.deepStrictEqual(
			made.ask({ ...day, when: "due" }, now, -300, zone).map((r) => r.label),
			["2026-07-13"],
		)
	})

	it("keeps local midnight on the right date on days when the clock changes", () => {
		const made = board()
		const instants = [
			Date.UTC(2026, 2, 8, 4, 59),
			Date.UTC(2026, 2, 8, 7),
			Date.UTC(2026, 10, 1, 4),
			Date.UTC(2026, 10, 1, 6),
		]
		for (const [i, at] of instants.entries()) {
			made.issues.file({ id: `i${i}`, title: "Open", priority: "high" }, ada(at), `f${i}`)
		}
		const days = question({
			bucket: "day",
			order: "label",
			filters: [{ column: "priority", op: "eq", value: "high" }],
		})
		assert.deepStrictEqual(
			made.ask(days, NOW, -240, "America/New_York").map((r) => [r.label, r.value]),
			[
				["2026-03-07", 1],
				["2026-03-08", 1],
				["2026-11-01", 2],
			],
		)
		assert.deepStrictEqual(made.ask(days, NOW, -240, "unknown/zone"), made.ask(days, NOW, -240))
	})

	it("answer counts by a group, and by day", () => {
		const made = board()
		made.issues.file({ id: "a", title: "One", priority: "high" }, ada(NOW - 2 * DAY), "k1")
		made.issues.file({ id: "b", title: "Two", priority: "high" }, ada(NOW - DAY), "k2")
		made.issues.file({ id: "c", title: "Three", priority: "low" }, ada(NOW - DAY), "k3")
		assert.deepStrictEqual(
			made.ask(question({ group: "priority" }), NOW).map((row) => [row.label, row.value]),
			[
				["high", 2],
				["low", 1],
			],
		)
		const days = made.ask(question({ bucket: "day", order: "label" }), NOW)
		assert.deepStrictEqual(
			days.map((row) => row.value),
			[1, 2],
		)
		// since: within the last day and a half
		assert.strictEqual(
			made.ask(
				question({ filters: [{ column: "created_at", op: "since", value: 1.5 }], shape: "number" }),
				NOW,
			)[0]?.value,
			2,
		)
	})
})

describe("dashboards", () => {
	it("counts the last seven due days through the reader's today, including at midnight", () => {
		const made = board()
		for (const due of [
			20_260_107, 20_260_108, 20_260_109, 20_260_114, 20_260_115, 20_260_116, 20_260_117,
		]) {
			made.issues.file({ id: `i${due}`, title: "Task", due }, ada(5), `file-${due}`)
		}
		const recent = question({
			filters: [{ column: "due", op: "since", value: 7 }],
			bucket: "day",
			when: "due",
			order: "label",
		})
		const dash = made.dashboards.create(
			{
				id: "dash",
				title: "Triage",
				charts: [{ title: "Due in the last week", question: recent }],
			},
			ada(6),
			"dashboard",
		)
		const labels = (at: number, offset: number) =>
			made.dashboards.answered(dash, at, offset)[0]?.answers.map((row) => row.label)
		const midnight = Date.UTC(2026, 0, 15)
		assert.deepStrictEqual(labels(midnight, 0), ["2026-01-09", "2026-01-14", "2026-01-15"])
		assert.deepStrictEqual(labels(midnight, -60), ["2026-01-08", "2026-01-09", "2026-01-14"])
		assert.deepStrictEqual(labels(midnight + DAY - 1, 60), [
			"2026-01-14",
			"2026-01-15",
			"2026-01-16",
		])
	})

	it("are made and changed by people, each change a line of history, its charts answered", () => {
		const made = board()
		const ada = person(ADA, NOW)
		made.issues.file({ id: "a", title: "One" }, ada, "k1")
		const dash = made.dashboards.create({ id: "dash_1", title: "Work" }, ada, "d1")
		const charts = [{ title: "By status", question: question({ group: "status" }) }]
		made.dashboards.edit(
			"dash_1",
			"charts",
			JSON.stringify(dash.charts),
			JSON.stringify(charts),
			ada,
			"d2",
		)
		const now = made.dashboards.get("dash_1")
		assert.deepStrictEqual(now?.charts, charts)
		const [answered] = made.dashboards.answered(now ?? dash, NOW)
		assert.deepStrictEqual(
			answered?.answers.map((row) => [row.label, row.value]),
			[["backlog", 1]],
		)
		assert.deepStrictEqual(
			made.history("dashboard", "dash_1").map((line) => line.field),
			["created", "charts"],
		)
		// undone, it has no charts again
		const line = made.history("dashboard", "dash_1").at(-1)
		made.undo(line?.seq ?? 0, person(ADA, NOW + 1), "u1")
		assert.deepStrictEqual(made.dashboards.get("dash_1")?.charts, [])
	})

	it("take only charts that are questions, and at most twelve", () => {
		const made = board()
		const ada = person(ADA, NOW)
		made.dashboards.create({ id: "dash_1", title: "Work" }, ada, "d1")
		const bad = JSON.stringify([{ title: "Raw", question: { sql: "SELECT * FROM people" } }])
		assert.strictEqual(
			tagOf(() => made.dashboards.edit("dash_1", "charts", "[]", bad, ada, "d2")),
			"BadInput",
		)
		const many = JSON.stringify(
			Array.from({ length: 13 }, () => ({ title: "x", question: question() })),
		)
		assert.strictEqual(
			tagOf(() => made.dashboards.edit("dash_1", "charts", "[]", many, ada, "d3")),
			"BadInput",
		)
	})

	it("are a person's to make: a bot is refused", () => {
		const made = board()
		const bot: Actor = { by: "agent_claude", kind: "agent", for: ADA, door: "mcp", at: NOW }
		assert.strictEqual(
			tagOf(() => made.dashboards.create({ id: "dash_1", title: "Mine" }, bot, "d1")),
			"PeopleOnly",
		)
	})
})
