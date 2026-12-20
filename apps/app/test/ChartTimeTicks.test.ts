import { assert, describe, it } from "vitest"
import { timeTicks } from "../src/ui/uicontext/components/charts/Scale.ts"

// SEEN 2026-12-19 (KIR-1309): a chart with one point a day over two days put hour ticks between them
// (Dec 18, 6 AM, 12 PM, 6 PM, Dec 19), as if there were readings at those hours.

const DAY = 86_400_000
const DEC_18 = Date.UTC(2026, 11, 18)

describe("a time axis", () => {
	it("ticks no finer than the unit its points are spaced by", () => {
		const room = Math.floor(900 / 84)
		const days = timeTicks(DEC_18, DEC_18 + DAY, room, "day")
		assert.strictEqual(days.unit, "day")
		assert.deepStrictEqual(days.values, [DEC_18, DEC_18 + DAY])
		// points an hour apart still get hours
		assert.strictEqual(timeTicks(DEC_18, DEC_18 + DAY, room, "hour").unit, "hour")
		// weekly points over a month tick by the week or the month, never by the day
		const weeks = timeTicks(DEC_18, DEC_18 + 28 * DAY, room, "week")
		assert.notStrictEqual(weeks.unit, "day")
		assert.notStrictEqual(weeks.unit, "hour")
	})
})
