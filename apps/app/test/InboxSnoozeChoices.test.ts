import { assert, describe, it } from "vitest"
import { snoozeChoicesAt } from "../src/InboxSnooze.ts"

// KIR-666: what a notice can be put to sleep until, each a time still to come, on the reader's clock.

const at = (iso: string) => new Date(iso).getTime()

describe("snoozeChoicesAt", () => {
	it("offers later today, tomorrow at nine and next Monday at nine", () => {
		// a Wednesday afternoon, local
		const now = new Date(2026, 11, 16, 15, 30).getTime()
		const [later, tomorrow, week] = snoozeChoicesAt(now)
		assert.deepStrictEqual(
			[later?.label, tomorrow?.label, week?.label],
			["Later today", "Tomorrow", "Next week"],
		)
		assert.strictEqual(at(later?.until ?? ""), now + 3 * 3_600_000)
		assert.strictEqual(at(tomorrow?.until ?? ""), new Date(2026, 11, 17, 9).getTime())
		assert.strictEqual(at(week?.until ?? ""), new Date(2026, 11, 21, 9).getTime())
	})

	it("on a Monday, next week is the Monday after", () => {
		const now = new Date(2026, 11, 14, 8).getTime()
		assert.strictEqual(
			at(snoozeChoicesAt(now)[2]?.until ?? ""),
			new Date(2026, 11, 21, 9).getTime(),
		)
	})
})
