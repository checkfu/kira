import { assert, describe, it } from "vitest"
import { dateMentions } from "../src/ui/uicontext/components/domain/DateWords.ts"

// SEEN on main's CI, on a Sunday: the @ menu offered "tomorrow" and "next week" as the same Monday,
// two options with one key, and the doc's editor failed to draw
describe("the dates the @ menu suggests", () => {
	it("offers each day once, on a Sunday as on any day", () => {
		const sunday = new Date(2026, 11, 20, 10, 0)
		const ids = dateMentions("", sunday, { reminders: true }).map(
			(each) => `${each.kind}:${each.id}`,
		)
		assert.deepStrictEqual(ids, [...new Set(ids)])
		assert.includeMembers(ids, ["date:2026-12-20", "date:2026-12-21"])
	})
})
