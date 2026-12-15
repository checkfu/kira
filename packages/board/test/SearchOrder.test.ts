import { assert, describe, it } from "vitest"
import { ARCHIVED_BY_WORDS, BY_WORDS, inSearchOrder, searchRank } from "../src/SearchOrder.ts"

// One order for every kind: a title that is the words, then one that starts with them, then what
// holds them elsewhere; archived things after the live ones of their kind of match. A title that is
// exactly the words asked is found before anything that only holds them, archived or not (a tester
// searched "Check: board issue" and the archived issue by that title came second).

const item = (title: string, archived = false) => ({ title, archived })

describe("the search order", () => {
	it("puts an archived title that is the words above anything that only holds them", () => {
		const exactButArchived = item("Check: board issue", true)
		assert.isBelow(searchRank(exactButArchived, "check: board issue"), BY_WORDS)
		// a live hit by its words, such as a message (BY_WORDS) or a description
		assert.isBelow(searchRank(exactButArchived, "check: board issue"), BY_WORDS)
	})

	it("puts a live exact title first, then an archived one, then live starts, then live holds", () => {
		const found = [
			item("Notes on the check: board issue"),
			item("Check: board issue and more"),
			item("Check: board issue", true),
			item("Check: board issue"),
		]
		assert.deepStrictEqual(
			inSearchOrder(found, "Check: board issue").map((each) => [each.title, each.archived]),
			[
				["Check: board issue", false],
				["Check: board issue", true],
				["Check: board issue and more", false],
				["Notes on the check: board issue", false],
			],
		)
	})

	it("leaves an archived start, or hold, below every live one", () => {
		const live = item("Plan the roadmap")
		assert.isBelow(searchRank(live, "roadmap"), searchRank(item("Roadmap review", true), "roadmap"))
		assert.isBelow(
			searchRank(live, "roadmap"),
			searchRank(item("Old plan for the roadmap", true), "roadmap"),
		)
		assert.strictEqual(
			searchRank(item("Old plan for the roadmap", true), "roadmap"),
			ARCHIVED_BY_WORDS,
		)
	})
})
