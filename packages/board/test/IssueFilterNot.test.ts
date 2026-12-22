import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { IssueFilter } from "../src/Issues.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// "Is not" on a field, the due and filed and changed spans, and the title's words: what the filter
// bar asks of the board, answered by the board.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const DAY = 24 * 60 * 60 * 1000
const THEN = Date.UTC(2026, 11, 1)

const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 2))
	board.people.join(BEN, "Ben", person(BEN, 3))
	board.projects.create({ id: "p1", title: "Launch" }, person(ADA, 4), "pk1")
	board.labels.create({ id: "l1", name: "Bug", color: "red" }, person(ADA, 5), "lk1")
	const file = (
		id: string,
		more: {
			readonly title: string
			readonly status?: "todo" | "done"
			readonly priority?: "urgent" | "low"
			readonly project?: string
			readonly assignee?: string
			readonly due?: number
			readonly by?: string
			readonly at?: number
		},
	) =>
		board.issues.file(
			{
				id,
				title: more.title,
				status: more.status ?? "todo",
				priority: more.priority ?? "low",
				project: more.project ?? null,
				assignee: more.assignee ?? null,
				...(more.due === undefined ? {} : { due: more.due }),
			},
			person(more.by ?? ADA, more.at ?? THEN),
			`k-${id}`,
		)
	file("a", {
		title: "Login page breaks",
		priority: "urgent",
		project: "p1",
		assignee: ADA,
		due: 20_261_210,
		at: THEN,
	})
	file("b", {
		title: "New header",
		status: "done",
		assignee: BEN,
		due: 20_261_220,
		by: BEN,
		at: THEN + 5 * DAY,
	})
	file("c", { title: "Plain page", priority: "urgent", at: THEN + 10 * DAY })
	board.issues.edit("a", "labels", "[]", '["l1"]', person(ADA, THEN + 11 * DAY), "ea")
	return board
}

const titles = (board: ReturnType<typeof seeded>, filter: IssueFilter) =>
	board.issues.list(filter, { order: "oldest", take: 100 }).entries.map((issue) => issue.id)

describe("the issue filter, turned round and by date", () => {
	const board = seeded()

	it("keeps what a field does not hold, and counts no project and no one as values", () => {
		assert.deepStrictEqual(titles(board, { without: { statuses: ["done"] } }), ["a", "c"])
		assert.deepStrictEqual(titles(board, { without: { priorities: ["urgent"] } }), ["b"])
		assert.deepStrictEqual(titles(board, { without: { projects: [null] } }), ["a"])
		assert.deepStrictEqual(titles(board, { without: { projects: ["p1"] } }), ["b", "c"])
		assert.deepStrictEqual(titles(board, { without: { assignees: [ADA] } }), ["b", "c"])
		assert.deepStrictEqual(titles(board, { without: { assignees: [null] } }), ["a", "b"])
		assert.deepStrictEqual(titles(board, { without: { labels: ["l1"] } }), ["b", "c"])
		assert.deepStrictEqual(titles(board, { without: { creators: [BEN] } }), ["a", "c"])
		assert.deepStrictEqual(titles(board, { without: { statuses: ["done"], projects: [null] } }), [
			"a",
		])
	})

	it("pages both sides of a negated interval inside the calendar window", () => {
		const filter = {
			dueWithin: { from: 20_261_210, to: 20_261_220 },
			due: { from: 20_261_211, to: 20_261_219, not: true },
		}
		const first = board.issues.list(filter, { order: "due", take: 1 })
		assert.deepStrictEqual(
			first.entries.map((issue) => issue.id),
			["a"],
		)
		assert.isNotNull(first.cursor)
		const second = board.issues.list(filter, { order: "due", take: 1, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			second.entries.map((issue) => issue.id),
			["b"],
		)
		assert.isNull(second.cursor)
	})

	it("keeps what falls inside a span of due days, or has none, and what falls outside it", () => {
		assert.deepStrictEqual(titles(board, { due: { from: 20_261_208, to: 20_261_212 } }), ["a"])
		assert.deepStrictEqual(titles(board, { due: { none: true } }), ["c"])
		assert.deepStrictEqual(titles(board, { due: { to: 20_261_215, open: true } }), ["a"])
		// "not": a missing day is outside any span
		assert.deepStrictEqual(
			titles(board, { due: { from: 20_261_208, to: 20_261_212, not: true } }),
			["b", "c"],
		)
		assert.deepStrictEqual(titles(board, { due: { none: true, not: true } }), ["a", "b"])
		// still owed: the done one is not overdue though its day is past
		assert.deepStrictEqual(titles(board, { due: { to: 20_261_225, open: true } }), ["a"])
	})

	it("keeps what was filed or changed within a span, or outside it", () => {
		assert.deepStrictEqual(titles(board, { created: { to: THEN + 6 * DAY } }), ["a", "b"])
		assert.deepStrictEqual(titles(board, { created: { to: THEN + 6 * DAY, not: true } }), ["c"])
		// "a" was changed last, when its label was put on
		assert.deepStrictEqual(titles(board, { updated: { from: THEN + 11 * DAY } }), ["a"])
		assert.deepStrictEqual(titles(board, { updated: { from: THEN + 11 * DAY, not: true } }), [
			"b",
			"c",
		])
	})

	it("keeps issues whose title holds every word, or does not", () => {
		assert.deepStrictEqual(titles(board, { title: { text: "page" } }), ["a", "c"])
		assert.deepStrictEqual(titles(board, { title: { text: "PAGE login" } }), ["a"])
		assert.deepStrictEqual(titles(board, { title: { text: "page", not: true } }), ["b"])
		// a percent or an underscore is a letter, not a wildcard
		assert.deepStrictEqual(titles(board, { title: { text: "100%" } }), [])
		assert.deepStrictEqual(titles(board, { title: { text: "p_ge" } }), [])
	})

	it("takes any title text its 200 characters allow, past a deployed board's pattern and bind limits", () => {
		for (const text of ["x".repeat(60), "é".repeat(30), "z ".repeat(100).trim(), "x".repeat(200)]) {
			assert.deepStrictEqual(titles(board, { title: { text } }), [], text)
			assert.deepStrictEqual(titles(board, { title: { text, not: true } }), ["a", "b", "c"], text)
			assert.deepStrictEqual(board.issues.counts({ title: { text } }), {}, text)
		}
		// a hundred words that are all there still find it
		assert.deepStrictEqual(titles(board, { title: { text: "N ".repeat(100).trim() } }), [
			"a",
			"b",
			"c",
		])
	})
})
