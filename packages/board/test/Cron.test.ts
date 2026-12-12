import { assert, describe, it } from "vitest"
import { isZone, nextSlot, parseCron } from "../src/Cron.ts"

// Schedules: a cron line read, and the next slot it names after a moment, in a time zone.

const at = (iso: string) => Date.parse(iso)
const next = (line: string, zone: string, after: string) => {
	const cron = parseCron(line)
	assert.isDefined(cron)
	const slot = cron === undefined ? undefined : nextSlot(cron, zone, at(after))
	return slot === undefined ? undefined : new Date(slot).toISOString()
}

describe("cron", () => {
	it("reads the five fields, and refuses what isn't a line", () => {
		assert.isDefined(parseCron("*/15 9-17 * * 1-5"))
		assert.isDefined(parseCron("0 0 1,15 * 7"))
		for (const bad of [
			"",
			"* * * *",
			"60 * * * *",
			"* 24 * * *",
			"* * 0 * *",
			"5-1 * * * *",
			"a * * * *",
		]) {
			assert.isUndefined(parseCron(bad), bad)
		}
	})

	it("finds the next slot after a moment, never the moment itself", () => {
		assert.strictEqual(next("0 9 * * *", "UTC", "2026-12-12T08:00:00Z"), "2026-12-12T09:00:00.000Z")
		assert.strictEqual(next("0 9 * * *", "UTC", "2026-12-12T09:00:00Z"), "2026-12-13T09:00:00.000Z")
		assert.strictEqual(
			next("*/15 * * * *", "UTC", "2026-12-12T10:07:00Z"),
			"2026-12-12T10:15:00.000Z",
		)
	})

	it("keeps to weekdays, months and days of the month", () => {
		// 2026-12-12 is a Saturday: the next weekday nine o'clock is Monday's
		assert.strictEqual(
			next("0 9 * * 1-5", "UTC", "2026-12-12T12:00:00Z"),
			"2026-12-14T09:00:00.000Z",
		)
		assert.strictEqual(
			next("30 6 1 3 *", "UTC", "2026-12-12T00:00:00Z"),
			"2027-03-01T06:30:00.000Z",
		)
		// both a day of the month and of the week: either counts
		assert.strictEqual(
			next("0 0 20 * 0", "UTC", "2026-12-12T01:00:00Z"),
			"2026-12-13T00:00:00.000Z",
		)
		// 7 is Sunday too
		assert.strictEqual(next("0 0 * * 7", "UTC", "2026-12-12T01:00:00Z"), "2026-12-13T00:00:00.000Z")
	})

	it("reads the hour in the schedule's own time zone, across a clock change", () => {
		// London is on GMT in December, and on BST (UTC+1) in July
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-12-12T00:00:00Z"),
			"2026-12-12T09:00:00.000Z",
		)
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-07-01T00:00:00Z"),
			"2026-07-01T08:00:00.000Z",
		)
		assert.strictEqual(
			next("0 9 * * *", "America/New_York", "2026-12-12T00:00:00Z"),
			"2026-12-12T14:00:00.000Z",
		)
		// the morning the clocks go forward in London, 29 March 2026
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-03-29T00:00:00Z"),
			"2026-03-29T08:00:00.000Z",
		)
	})

	it("says none for a day that never comes, and knows a zone from a word", () => {
		assert.isUndefined(next("0 0 31 2 *", "UTC", "2026-12-12T00:00:00Z"))
		assert.isTrue(isZone("Asia/Tokyo"))
		assert.isFalse(isZone("Nowhere/Land"))
	})
})
