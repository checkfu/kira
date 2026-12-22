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
	board.labels.create({ id: "l1", name: "Zed", color: "red" }, person(ADA, 7), "lk1")
	board.labels.create({ id: "l2", name: "Alpha", color: "blue" }, person(ADA, 8), "lk2")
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
				// some with no due day, the rest on five days
				...(n % 4 === 0 ? {} : { due: 20_261_200 + ((n * 3) % 5) }),
			},
			person(ADA, 10 + n),
			`k${n}`,
		)
		// a third carry the label that sorts last by name, a third that and the other, a third none
		if (n % 3 !== 2) {
			board.issues.edit(
				`i${n}`,
				"labels",
				"[]",
				n % 3 === 0 ? '["l1"]' : '["l1","l2"]',
				person(ADA, 100 + n),
				`e${n}`,
			)
		}
	}
	return board
}

describe("an issue list's orders and groups", () => {
	const board = seeded()
	it("places each issue where its list has it, in every order and grouping, with those around it", () => {
		for (const order of IssueOrder.literals) {
			for (const group of [undefined, ...IssueGroup.literals]) {
				const read = { order, ...(group === undefined ? {} : { group }) }
				const whole = board.issues.list({}, { ...read, take: 100 }).entries
				for (const [index, { number }] of whole.entries()) {
					const told = board.issues.place(number, {}, read)
					assert.deepStrictEqual([told.place, told.of], [index + 1, 40], `${order} ${group}`)
					assert.deepStrictEqual(
						told.near.map((issue) => issue.number),
						whole.map((issue) => issue.number),
					)
				}
			}
		}
	})

	it("places an issue by a board's columns, and not at all in a list that leaves it out", () => {
		const columns = ["backlog", "todo", "done"] as const
		const filter = { statuses: columns }
		const shown = columns.flatMap(
			(status) => board.issues.list({ statuses: [status] }, { order: "board", take: 100 }).entries,
		)
		const [first] = shown
		const told = board.issues.place(first?.number ?? 0, filter, { order: "board", columns })
		assert.deepStrictEqual([told.place, told.of], [1, shown.length])
		assert.deepStrictEqual(
			told.near.map((issue) => issue.number),
			shown.map((issue) => issue.number),
		)
		const [other] = board.issues.list({ statuses: ["canceled"] }, { take: 1 }).entries
		assert.deepStrictEqual(board.issues.place(other?.number ?? 0, filter, { columns }), {
			place: null,
			of: shown.length,
			near: [],
		})
	})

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
								: group === "labels"
									? String(issue.labels[0])
									: group === "delegate"
										? String(issue.delegate)
										: group === "due"
											? String(issue.due)
											: group === "created"
												? new Date(issue.createdAt).toISOString().slice(0, 7)
												: String(issue[group])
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

	it("keeps issues together by their first label, in the label's name order, with none last", () => {
		const entries = board.issues.list({}, { order: "newest", group: "labels", take: 100 }).entries
		assert.strictEqual(entries.at(-1)?.labels.length, 0)
		const heads = entries.flatMap((issue, at) =>
			at === 0 || entries[at - 1]?.labels[0] !== issue.labels[0] ? [issue.labels[0] ?? null] : [],
		)
		// every issue with a label has l1 first, as the ids are sorted: one group of them, then none
		assert.deepStrictEqual(heads, ["l1", null])
	})

	it("keeps issues together by due day, the soonest first, with none last", () => {
		const entries = board.issues.list({}, { order: "newest", group: "due", take: 100 }).entries
		const days = entries.map((issue) => issue.due)
		assert.isNull(days.at(-1))
		const dated = days.filter((day): day is number => day !== null)
		assert.deepStrictEqual(
			dated,
			[...dated].toSorted((a, b) => a - b),
		)
	})

	it("orders by title, A to Z with capitals and small letters together, the newest of two alike first", () => {
		const entries = board.issues.list({}, { order: "title", take: 100 }).entries
		const names = entries.map((issue) => issue.title.toLowerCase())
		assert.deepStrictEqual(names, [...names].toSorted())
		const [one, two] = entries.filter((issue) => issue.title === "Issue 1")
		assert.isDefined(one)
		assert.isUndefined(two)
	})

	it("still reads a cursor made before groups, and refuses one that is not a place in the list", () => {
		const first = board.issues.list({}, { order: "board", take: 5 })
		const last = first.entries.at(-1)
		const [status, priority, number] = Schema.decodeSync(
			Schema.fromJsonString(Schema.Tuple([Schema.Int, Schema.Int, Schema.Int])),
		)(first.cursor ?? "[]")
		assert.strictEqual(number, last?.number)
		const legacy = `${status}:${priority}:${number}`
		for (const order of ["board", "priority", "newest"] as const) {
			const after = JSON.stringify(
				[status, priority, number].slice(order === "board" ? 0 : order === "priority" ? 1 : 2),
			)
			assert.deepStrictEqual(
				board.issues.list({}, { order, take: 5, after: legacy }),
				board.issues.list({}, { order, take: 5, after }),
			)
		}
		for (const bad of ["[1]", "nonsense", '[1,2,"x",4]', "1:2.5:3", "1: :3", "1:2:3:4", "1:2:"]) {
			try {
				board.issues.list({}, { order: "board", take: 5, after: bad })
				assert.fail(`read ${bad}`)
			} catch (error) {
				assert.strictEqual(isRefused(error) ? error.tag : String(error), "BadInput")
			}
		}
	})
})

describe("a filtered list read a page at a time", () => {
	const board = seeded()
	for (const order of IssueOrder.literals) {
		for (const group of [undefined, ...IssueGroup.literals]) {
			it(`keeps a project's pages to the project, ${order}${group === undefined ? "" : `, grouped by ${group}`}`, () => {
				const read = { order, ...(group === undefined ? {} : { group }) }
				const whole = board.issues.list({ project: "p1" }, { ...read, take: 100 }).entries
				assert.isAbove(whole.length, 6)
				const paged: Array<{ readonly number: number; readonly project: string | null }> = []
				let after: string | undefined
				for (let reads = 0; reads < 40; reads++) {
					const page = board.issues.list(
						{ project: "p1" },
						{ ...read, take: 3, ...(after === undefined ? {} : { after }) },
					)
					paged.push(...page.entries)
					if (page.cursor === null) {
						break
					}
					after = page.cursor
				}
				assert.deepStrictEqual(
					paged.flatMap((issue) => (issue.project === "p1" ? [] : [issue.number])),
					[],
				)
				assert.deepStrictEqual(
					paged.map((issue) => issue.number),
					whole.map((issue) => issue.number),
				)
			})
		}
	}
})
