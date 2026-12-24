import { assert, describe, it } from "vitest"
import { daysIn, markOf, moved, shapeOf, spanOf } from "../src/Timeline.ts"

// Where a project's bar and marks stand, from its days alone.

const EN = "en-US"

describe("the stretch a zoom shows", () => {
	it("starts one unit before today's, over the turn of a year", () => {
		const month = spanOf("month", "2027-01-15", 0, EN)
		assert.deepStrictEqual([month.from, month.end], ["2026-12-01", "2027-12-01"])
		assert.deepStrictEqual(
			month.ticks.slice(0, 3).map(({ label }) => label),
			["Dec 2026", "Jan 2027", "Feb"],
		)
		const quarter = spanOf("quarter", "2027-01-15", 0, EN)
		assert.deepStrictEqual([quarter.from, quarter.end], ["2026-10-01", "2029-10-01"])
		assert.deepStrictEqual(
			quarter.ticks.slice(0, 2).map(({ label }) => label),
			["Q4 2026", "Q1 2027"],
		)
		// the week of Monday Dec 28, and the one before it
		assert.strictEqual(spanOf("week", "2027-01-01", 0, EN).from, "2026-12-21")
	})

	it("gives each month its own days' width, and moves by whole units", () => {
		const { ticks, width } = spanOf("month", "2028-01-31", 0, EN)
		// December, January, and February of a leap year
		assert.deepStrictEqual(
			ticks.slice(0, 3).map((tick) => daysIn("month", tick.width)),
			[31, 31, 29],
		)
		assert.strictEqual(
			ticks.reduce((sum, tick) => sum + tick.width, 0),
			width,
		)
		assert.strictEqual(spanOf("month", "2027-01-31", 1, EN).from, "2027-01-01")
		assert.strictEqual(spanOf("month", "2027-01-31", -6, EN).from, "2026-06-01")
	})
})

describe("where a project stands", () => {
	// 2026-12-01 up to 2027-12-01, five pixels a day
	const span = spanOf("month", "2027-01-15", 0, EN)

	it("is a bar from its start through its target day", () => {
		assert.deepStrictEqual(shapeOf(span, { start: 20_261_231, target: 20_270_101 }), {
			_tag: "Bar",
			at: 150,
			width: 10,
			cutStart: false,
			cutEnd: false,
		})
		// one day long
		assert.deepInclude(shapeOf(span, { start: 20_261_201, target: 20_261_201 }), {
			at: 0,
			width: 5,
		})
	})

	it("is cut where the stretch ends, and says which end is off it", () => {
		assert.deepStrictEqual(shapeOf(span, { start: 20_260_101, target: 20_281_231 }), {
			_tag: "Bar",
			at: 0,
			width: span.width,
			cutStart: true,
			cutEnd: true,
		})
		// the last day shown is not cut, the next is
		assert.deepInclude(shapeOf(span, { start: 20_271_101, target: 20_271_130 }), { cutEnd: false })
		assert.deepInclude(shapeOf(span, { start: 20_271_101, target: 20_271_201 }), { cutEnd: true })
	})

	it("is a point with one date, off the stretch, or undated", () => {
		assert.deepStrictEqual(shapeOf(span, { start: null, target: 20_261_211 }), {
			_tag: "Point",
			at: 50,
			end: "target",
		})
		assert.deepInclude(shapeOf(span, { start: 20_261_211, target: null }), { end: "start" })
		assert.deepStrictEqual(shapeOf(span, { start: 20_260_101, target: 20_261_130 }), {
			_tag: "Off",
			side: "before",
		})
		assert.deepStrictEqual(shapeOf(span, { start: 20_271_201, target: null }), {
			_tag: "Off",
			side: "after",
		})
		assert.deepStrictEqual(shapeOf(span, { start: null, target: null }), { _tag: "Undated" })
	})

	it("marks a milestone's day only while it is shown", () => {
		assert.strictEqual(markOf(span, 20_261_202), 5)
		assert.isNull(markOf(span, 20_261_130))
		assert.isNull(markOf(span, 20_271_201))
		assert.isNull(markOf(span, null))
	})
})

describe("moving an end", () => {
	it("crosses months and years, and stops at the other end", () => {
		const dates = { start: 20_261_230, target: 20_270_102 }
		assert.deepStrictEqual(moved(dates, "target", 30), { ...dates, target: 20_270_201 })
		assert.deepStrictEqual(moved(dates, "start", 2), { ...dates, start: 20_270_101 })
		assert.deepStrictEqual(moved(dates, "start", 90), { ...dates, start: 20_270_102 })
		assert.deepStrictEqual(moved(dates, "target", -90), { ...dates, target: 20_261_230 })
		assert.deepStrictEqual(moved({ start: null, target: 20_270_102 }, "target", -3), {
			start: null,
			target: 20_261_230,
		})
	})
})
