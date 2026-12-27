import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import { CHART_ROWS_MOST } from "../src/DoorDashboards.ts"
import { LakeView, questionOf } from "../src/Questions.ts"
import type { Question, QuestionAsked } from "../src/Questions.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An agent asks how many and how much of the same records, by the same counting, as a dashboard.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2026, 11, 24)

/** Issues done per week, by who they are assigned to. */
const PER_WEEK_ASKED = {
	view: "lake_issues",
	filters: [{ column: "status", op: "eq", value: "done" }],
	group: "assignee",
	bucket: "week",
	measure: { count: true },
	order: "label",
	limit: 100,
} satisfies QuestionAsked
const PER_WEEK: Question = { ...PER_WEEK_ASKED, shape: "bar" }

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	for (const [at, assignee, status] of [
		[1, ADA, "done"],
		[2, ADA, "done"],
		[3, BOB, "done"],
		[9, BOB, "done"],
		[9, BOB, "todo"],
	] as const) {
		const id = `i_${at}_${assignee}_${status}_${board.issues.list({}, { take: 50 }).entries.length}`
		board.issues.file({ id, title: "One", assignee, status }, person(ADA, NOW - at * DAY), id)
	}
	board.dashboards.create(
		{
			id: "dash_1",
			title: "Weekly digest",
			charts: [
				{ title: "Done", question: PER_WEEK },
				{ title: "Gone", question: { ...PER_WEEK, group: "nobody" } },
			],
		},
		person(ADA, 5),
		"d1",
	)
	const call = {
		actor: actorOf(ADA, CLAUDE, "mcp", NOW),
		link: (path: string) => `https://kira.example${path}`,
		newId: (type: string) => `${type}_1`,
	}
	return { board, door: makeDoor(board), call }
}

describe("dashboards at the door", () => {
	it("counts an issue under its current milestone after moves, deletion and undo", () => {
		const { board, door, call } = setUp()
		const ada = (at: number) => person(ADA, at)
		board.projects.create({ id: "launch", title: "Launch" }, ada(6), "launch")
		board.projects.create({ id: "web", title: "Web" }, ada(7), "web")
		board.milestones.create({ id: "m1", project: "launch", name: "Alpha" }, ada(8), "m1")
		const issue = board.issues.file(
			{ id: "ship", title: "Ship", priority: "urgent", project: "launch", milestone: "m1" },
			ada(9),
			"ship",
		)
		const question = {
			view: "lake_issues",
			filters: [{ column: "priority", op: "eq", value: "urgent" }],
			group: "milestone",
		} satisfies QuestionAsked
		board.dashboards.create(
			{
				id: "progress",
				title: "Launch",
				charts: [{ title: "Urgent", question: questionOf(question) }],
			},
			ada(10),
			"progress",
		)
		const check = (label: string | null) => {
			assert.strictEqual(
				door.get({ issue: String(issue.number) }, call).issue?.milestone,
				label === null ? null : "Alpha",
			)
			const rows = [{ label, value: 1 }]
			assert.deepStrictEqual(door.get({ question }, call).question?.rows, rows)
			assert.deepStrictEqual(
				door.get({ dashboard: "progress" }, call).dashboard?.charts[0]?.rows,
				rows,
			)
		}
		check("m1")
		board.issues.edit("ship", "project", "launch", "web", ada(11), "move")
		check(null)
		board.undo(board.lastLine(), ada(12), "undo-move")
		check("m1")
		board.milestones.edit("m1", "archived", false, true, ada(13), "remove")
		check(null)
		board.undo(board.lastLine(), ada(14), "undo-remove")
		check("m1")
	})

	it("counts weeks on the same side of midnight as the reader's dashboard", () => {
		const { board, door, call } = setUp()
		const offset = -300
		const question = PER_WEEK_ASKED
		const expected = board
			.ask(PER_WEEK, NOW, offset)
			.map(({ label, series, value }) => ({ label, ...(series === null ? {} : { series }), value }))
		assert.notDeepEqual(door.get({ question }, call).question?.rows, expected)
		assert.deepStrictEqual(door.get({ question, offset }, call).question?.rows, expected)
		assert.deepStrictEqual(
			door.get({ dashboard: "dash_1", offset }, call).dashboard?.charts[0]?.rows,
			expected,
		)
	})

	it("lists them, reads one by its title, and answers a question as a chart does", () => {
		const { board, door, call } = setUp()
		const hit = {
			id: "dash_1",
			title: "Weekly digest",
			url: "https://kira.example/dashboard/dash_1",
		}
		assert.deepStrictEqual(door.search({ text: "digest" }, call).dashboards, [hit])
		assert.deepStrictEqual(door.search({}, call).dashboards, [hit])
		assert.deepStrictEqual(door.search({ text: "budget" }, call).dashboards, [])

		const onScreen = board.ask(PER_WEEK, NOW).map(({ label, series, value }) => ({
			label,
			...(series === null ? {} : { series }),
			value,
		}))
		assert.strictEqual(
			onScreen.reduce((sum, { value }) => sum + (value ?? 0), 0),
			4,
		)
		const { dashboard } = door.get({ dashboard: "weekly digest" }, call)
		assert.deepInclude(dashboard, hit)
		assert.deepStrictEqual(dashboard?.charts[0]?.rows, onScreen)
		// a chart that can't be asked says why, and the others still answer
		assert.include(dashboard?.charts[1]?.failed, "nobody")

		assert.deepStrictEqual(door.get({ question: PER_WEEK_ASKED }, call).question, {
			rows: onScreen,
		})
		// said in as few words as can be: a count
		assert.deepStrictEqual(
			door.get({ question: { view: "lake_issues", limit: undefined } }, call).question?.rows,
			[{ label: null, value: 5 }],
		)
	})

	it("says when an answer is as long as its limit, and cuts a long chart", () => {
		const { board, door, call } = setUp()
		for (let at = 0; at < CHART_ROWS_MOST + 5; at += 1) {
			const id = `old_${at}`
			board.issues.file({ id, title: "Old" }, person(ADA, NOW - (at + 30) * DAY), id)
		}
		const perDay = { view: "lake_issues", bucket: "day", limit: 3 } as const
		assert.deepInclude(door.get({ question: perDay }, call).question, { full: true })
		board.dashboards.create(
			{
				id: "dash_2",
				title: "Daily",
				charts: [
					{
						title: "All",
						question: {
							...PER_WEEK,
							filters: [],
							bucket: "day",
							limit: 1000,
						},
					},
				],
			},
			person(ADA, 6),
			"d2",
		)
		const [chart] = door.get({ dashboard: "dash_2" }, call).dashboard?.charts ?? []
		assert.lengthOf(chart?.rows ?? [], CHART_ROWS_MOST)
		assert.isTrue(chart?.more)
	})

	it("asks of views that hold no text anyone wrote", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		const words = "Pelican"
		board.issues.file({ id: "i1", title: words, description: words }, person(ADA, 2), "i1")
		board.issues.edit("i1", "description", words, `${words} two`, person(ADA, 3), "i2")
		board.code.host({ id: "s1", title: words, prompt: words, model: "m" }, person(ADA, 4), "s1")
		board.costs.keep("s1", [{ turn: 1, micros: 5, unpriced: 0, at: 6 }])
		sql.run(
			`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, state, why, input, created_at)
			VALUES ('r1', 'auto_a', 1, 1, 'manual', 't1', ?, 100, 'queued', ?1, ?1, 7)`.replace(
				"?,",
				`'${ADA}',`,
			),
			words,
		)
		for (const view of LakeView.literals) {
			const held = sql.all(`SELECT * FROM ${view}`)
			assert.isNotEmpty(held)
			assert.notInclude(JSON.stringify(held), words)
		}
	})

	it("refuses a column that isn't there and a dashboard that isn't, and lets no agent make one", () => {
		const { board, door, call } = setUp()
		const why = (work: () => void) =>
			Result.match(answering(work), {
				onFailure: ({ refused, reason }) => `${refused}: ${reason}`,
				onSuccess: () => "answered",
			})
		assert.include(
			why(() => door.get({ question: { view: "lake_issues", group: "description" } }, call)),
			"BadInput: lake_issues has no column description.",
		)
		assert.include(
			why(() => door.get({ dashboard: "Nothing" }, call)),
			"NotFound",
		)
		assert.include(
			why(() => board.dashboards.create({ id: "dash_3", title: "Mine" }, call.actor, "d3")),
			"PeopleOnly",
		)
	})
})
