import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { IssueGroup, IssueOrder } from "../src/Issues.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A list read a page at a time, in each order and grouping, holds what one read of it all holds,
// in the same order: no row twice, none left out, each group's rows together.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const STATUSES = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const
const PRIORITIES = ["none", "urgent", "high", "medium", "low"] as const

/** A board of 40 issues spread over statuses, priorities, three projects and two people. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 2))
	board.people.join(BEN, "Ben", person(BEN, 3))
	board.projects.create({ id: "p1", title: "Launch" }, person(ADA, 4), "pk1")
	board.projects.create({ id: "p2", title: "Beta" }, person(ADA, 5), "pk2")
	board.projects.create({ id: "p3", title: "Docs" }, person(ADA, 6), "pk3")
	const projects = ["p1", "p2", "p3", null] as const
	const people = [ADA, BEN, null] as const
	for (let n = 0; n < 40; n++) {
		board.issues.file(
			{
				id: `i${n}`,
				title: `Issue ${n}`,
				status: STATUSES[(n * 7) % STATUSES.length],
				priority: PRIORITIES[(n * 3) % PRIORITIES.length],
				project: projects[(n * 5) % projects.length],
				assignee: people[(n * 11) % people.length],
			},
			person(ADA, 10 + n),
			`k${n}`,
		)
	}
	return board
}

describe("an issue list's orders and groups", () => {
	const board = seeded()
	for (const order of IssueOrder.literals) {
		for (const group of [undefined, ...IssueGroup.literals]) {
			it(`pages ${order}${group === undefined ? "" : `, grouped by ${group}`}, as one read does`, () => {
				const whole = board.issues.list(
					{},
					{ order, ...(group === undefined ? {} : { group }), take: 100 },
				)
				assert.isNull(whole.cursor)
				assert.strictEqual(whole.entries.length, 40)
				const paged: Array<number> = []
				let after: string | undefined
				for (let reads = 0; reads < 40; reads++) {
					const page = board.issues.list(
						{},
						{
							order,
							...(group === undefined ? {} : { group }),
							take: 6,
							...(after === undefined ? {} : { after }),
						},
					)
					paged.push(...page.entries.map((issue) => issue.number))
					if (page.cursor === null) {
						break
					}
					after = page.cursor
				}
				assert.deepStrictEqual(
					paged,
					whole.entries.map((issue) => issue.number),
				)
				// each group's rows sit together
				if (group !== undefined) {
					const of = (issue: (typeof whole.entries)[number]) =>
						group === "project"
							? String(issue.project)
							: group === "assignee"
								? String(issue.assignee)
								: issue[group]
					const seen: Array<string> = []
					for (const issue of whole.entries) {
						const value = of(issue)
						if (seen.at(-1) !== value) {
							assert.notInclude(seen, value)
							seen.push(value)
						}
					}
				}
			})
		}
	}

	it("puts what has no project, and who has nobody, last; newest first inside a group", () => {
		const byProject = board.issues.list(
			{},
			{ order: "newest", group: "project", take: 100 },
		).entries
		assert.strictEqual(byProject.at(-1)?.project, null)
		assert.strictEqual(byProject[0]?.project, "p2")
		const byPerson = board.issues.list(
			{},
			{ order: "newest", group: "assignee", take: 100 },
		).entries
		assert.strictEqual(byPerson.at(-1)?.assignee, null)
		const ada = byPerson.filter((issue) => issue.assignee === ADA).map((issue) => issue.number)
		assert.deepStrictEqual(
			ada,
			[...ada].toSorted((a, b) => b - a),
		)
	})

	it("still reads a cursor made before groups, and refuses one that is not a place in the list", () => {
		const first = board.issues.list({}, { order: "board", take: 5 })
		const last = first.entries.at(-1)
		const [status, priority, number] = Schema.decodeSync(
			Schema.fromJsonString(Schema.Tuple([Schema.Int, Schema.Int, Schema.Int])),
		)(first.cursor ?? "[]")
		assert.strictEqual(number, last?.number)
		const old = board.issues.list(
			{},
			{ order: "board", take: 5, after: `${status}:${priority}:${number}` },
		)
		const now = board.issues.list({}, { order: "board", take: 5, after: first.cursor ?? "" })
		assert.deepStrictEqual(old, now)
		for (const bad of ["[1]", "nonsense", '[1,2,"x",4]']) {
			try {
				board.issues.list({}, { order: "board", take: 5, after: bad })
				assert.fail(`read ${bad}`)
			} catch (error) {
				assert.strictEqual(isRefused(error) ? error.tag : String(error), "BadInput")
			}
		}
	})
})
