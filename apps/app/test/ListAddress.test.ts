import { assert, describe, it } from "vitest"
import { nothingChosen } from "../src/FilterBar.ts"
import { chosenOf, narrows, searchOf } from "../src/ListAddress.ts"

// An issue list's filter in its address.

describe("a list's filter in its address", () => {
	// KIR-364-era filters: who filed it, the dates, the title's words and "is not"
	it("keeps who filed it, the dates, the title's words and what is turned round", () => {
		const chosen = chosenOf({
			creator: "ada@example.com",
			due: "overdue,week", // one choice: the first
			created: "month",
			updated: "yesterday",
			title: "  login page  ",
			status: "todo",
			not: "status,due,archived,nonsense",
		})
		assert.deepStrictEqual(chosen, {
			...nothingChosen,
			creator: ["ada@example.com"],
			due: ["overdue"],
			created: ["month"],
			title: ["login page"],
			status: ["todo"],
			// the archived choice is a sentence, not turned round; and a field that is none is dropped
			not: ["status", "due"],
		})
		assert.deepStrictEqual(chosenOf(searchOf(chosen)), chosen)
		// "is not" on a field that keeps nothing says nothing
		assert.deepStrictEqual(searchOf({ ...nothingChosen, not: ["status"] }), {})
		assert.isFalse(narrows({ ...nothingChosen, not: ["status"] }))
	})

	it("keeps a milestone, or none, and what is turned round", () => {
		const chosen = chosenOf({ milestone: "m_1", not: "milestone" })
		assert.deepStrictEqual(chosen, { ...nothingChosen, milestone: ["m_1"], not: ["milestone"] })
		assert.deepStrictEqual(chosenOf(searchOf(chosen)), chosen)
		assert.deepStrictEqual(chosenOf({ milestone: "none" }).milestone, [":none"])
	})

	it("reads what the filter bar could have chosen, and writes it back the same", () => {
		const chosen = chosenOf({
			status: "todo,in_progress",
			priority: "urgent",
			assignee: "ada@example.com",
			project: "none",
			archived: "shown",
			outside: "yes",
			labels: "label_a,label_b",
		})
		assert.deepStrictEqual(chosen, {
			...nothingChosen,
			status: ["todo", "in_progress"],
			priority: ["urgent"],
			assignee: ["ada@example.com"],
			project: [":none"],
			archived: ["shown"],
			outside: ["yes"],
			labels: ["label_a", "label_b"],
		})
		assert.deepStrictEqual(chosenOf(searchOf(chosen)), chosen)
		assert.deepStrictEqual(searchOf(nothingChosen), {})
	})

	it("drops what no filter could hold, never failing", () => {
		const chosen = chosenOf({
			status: "todo,flying,,todo",
			priority: "soonish",
			assignee: "ada@example.com,ben@example.com",
			delegate: "two words",
			archived: "always",
			outside: "maybe",
			parent: "x".repeat(201),
		})
		// an unknown status is gone and a repeated one kept once; a one-value field keeps its first
		assert.deepStrictEqual(chosen, {
			...nothingChosen,
			status: ["todo"],
			assignee: ["ada@example.com"],
		})
		assert.isFalse(narrows(chosenOf({ status: "flying" })))
		assert.isTrue(narrows(chosen))
	})

	// KIR-666: the people in the issue's project
	it("keeps a project's member", () => {
		assert.deepStrictEqual(chosenOf({ member: "ben@example.com" }).member, ["ben@example.com"])
	})
})
