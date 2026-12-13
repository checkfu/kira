import { assert, describe, it } from "vitest"
import { nothingChosen } from "../src/FilterBar.ts"
import { chosenOf, narrows, searchOf } from "../src/ListAddress.ts"

// An issue list's filter in its address.

describe("a list's filter in its address", () => {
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
})
