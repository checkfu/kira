import { assert, describe, it } from "vitest"
import { dateMentions } from "../src/ui/uicontext/components/domain/DateWords.ts"

// SEEN on main's CI, on a Sunday: the @ menu offered "tomorrow" and "next week" as the same Monday,
// two options with one key, and the doc's editor failed to draw
describe("the dates the @ menu suggests", () => {
	it("stays in the requested month when the same day does not exist", () => {
		for (const [start, phrase, expected] of [
			[new Date(2027, 0, 31), "in a month", "2027-02-28"],
			[new Date(2027, 11, 31), "in 2 months", "2028-02-29"],
			[new Date(2028, 1, 29), "12 months from now", "2029-02-28"],
			[new Date(2027, 0, 31), "2 months", "2027-03-31"],
		] as const) {
			assert.strictEqual(dateMentions(phrase, start)[0]?.id, expected)
		}
	})

	it("reads a reminder in an hour as a relative time", () => {
		const now = new Date(2027, 0, 31, 12, 30)
		const reminders = dateMentions("remind me in an hour", now, { reminders: true })
		assert.strictEqual(reminders[0]?.id, new Date(2027, 0, 31, 13, 30).toISOString())
	})

	it("offers each day once, on a Sunday as on any day", () => {
		const sunday = new Date(2026, 11, 20, 10, 0)
		const ids = dateMentions("", sunday, { reminders: true }).map(
			(each) => `${each.kind}:${each.id}`,
		)
		assert.deepStrictEqual(ids, [...new Set(ids)])
		assert.includeMembers(ids, ["date:2026-12-20", "date:2026-12-21"])
	})
})
