import { assert, describe, it } from "vitest"
import { dueSpan, filterOf, timeSpan } from "@kira/board/ChosenFilter"
import { nothingChosen, picked, withoutField } from "../src/FilterBar.ts"

// What a list's filter asks of the board: each field turned round, "is not", and the dates worked
// from the clock. 2026-12-16 is a Wednesday.
const WEDNESDAY = new Date(2026, 11, 16, 15, 30)

describe("what the filter asks of the board", () => {
	it("asks for what is chosen, and for the opposite of what is turned round", () => {
		const chosen = {
			...nothingChosen,
			status: ["done", "canceled"],
			priority: ["urgent"],
			assignee: ["ada@example.com"],
			project: [":none"],
			labels: ["l1"],
			creator: ["bea@example.com"],
		}
		assert.deepStrictEqual(filterOf(chosen, WEDNESDAY), {
			statuses: ["done", "canceled"],
			priorities: ["urgent"],
			assignee: "ada@example.com",
			project: null,
			labels: ["l1"],
			createdBy: "bea@example.com",
		})
		assert.deepStrictEqual(
			filterOf(
				{
					...chosen,
					not: ["status", "priority", "assignee", "project", "labels", "creator"],
				},
				WEDNESDAY,
			),
			{
				without: {
					statuses: ["done", "canceled"],
					priorities: ["urgent"],
					assignees: ["ada@example.com"],
					projects: [null],
					labels: ["l1"],
					creators: ["bea@example.com"],
				},
			},
		)
	})

	it("asks for a milestone, none, or the issues in any other", () => {
		const chosen = { ...nothingChosen, milestone: ["m1"] }
		assert.deepStrictEqual(filterOf(chosen, WEDNESDAY), { milestone: "m1" })
		assert.deepStrictEqual(filterOf({ ...chosen, milestone: [":none"] }, WEDNESDAY), {
			milestone: null,
		})
		assert.deepStrictEqual(filterOf({ ...chosen, not: ["milestone"] }, WEDNESDAY), {
			without: { milestones: ["m1"] },
		})
	})

	it("works the ready-made dates from the clock, Monday to Sunday, and the title's words", () => {
		assert.deepStrictEqual(dueSpan("overdue", WEDNESDAY), { to: 20_261_215, open: true })
		assert.deepStrictEqual(dueSpan("week", WEDNESDAY), { from: 20_261_214, to: 20_261_220 })
		assert.deepStrictEqual(dueSpan("none", WEDNESDAY), { none: true })
		assert.isUndefined(dueSpan("someday", WEDNESDAY))
		const week = timeSpan("week", WEDNESDAY)
		assert.strictEqual(week?.from, new Date(2026, 11, 14).getTime())
		assert.strictEqual(week?.to, new Date(2026, 11, 21).getTime() - 1)
		assert.strictEqual(timeSpan("today", WEDNESDAY)?.from, new Date(2026, 11, 16).getTime())
		assert.strictEqual(timeSpan("month", WEDNESDAY)?.to, new Date(2027, 0, 1).getTime() - 1)
		assert.deepStrictEqual<unknown>(
			filterOf(
				{
					...nothingChosen,
					due: ["overdue"],
					created: ["today"],
					not: ["due", "title"],
					title: ["login page"],
				},
				WEDNESDAY,
			),
			{
				due: { to: 20_261_215, open: true, not: true },
				created: timeSpan("today", WEDNESDAY),
				title: { text: "login page", not: true },
			},
		)
	})

	it("turns a field round from its menu, and takes the turn off with the field", () => {
		const menu = { step: "priority", query: "" } as const
		const once = picked(menu, { ...nothingChosen, priority: ["urgent"] }, ":not")
		assert.deepStrictEqual(once.chosen.not, ["priority"])
		// the menu stays where it was for the next pick
		assert.deepStrictEqual(once.menu, menu)
		assert.deepStrictEqual(picked(menu, once.chosen, ":not").chosen.not, [])
		assert.deepStrictEqual(withoutField(once.chosen, "priority"), nothingChosen)
		// a field that is a sentence of its own is not turned round
		const archived = picked({ step: "archived", query: "" }, nothingChosen, ":not")
		assert.deepStrictEqual(archived.chosen.not, [])
	})

	it("takes words typed in the field list as the title's, whole", () => {
		const found = picked({ step: "fields", query: "x" }, nothingChosen, "title:login page: 2")
		assert.deepStrictEqual(found.chosen.title, ["login page: 2"])
		assert.isNull(found.menu)
	})

	// KIR-666: only the issues of projects a person is in; it is not turned round
	it("asks for a project's member, and is not turned round", () => {
		const filter = filterOf({ ...nothingChosen, member: ["ben@example.com"] }, WEDNESDAY)
		assert.strictEqual(filter.projectMember, "ben@example.com")
		const flipped = picked({ step: "member", query: "" }, nothingChosen, ":not")
		assert.deepStrictEqual(flipped.chosen.not, [])
	})
})
