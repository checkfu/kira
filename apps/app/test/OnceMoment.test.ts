import { assert, describe, it } from "vitest"
import { localOf, momentOf } from "../src/OnceMoment.ts"

// A schedule's one moment: a wall-clock time in its own zone, kept as milliseconds.

describe("the moment a schedule runs once", () => {
	it("is the wall clock of its zone, winter and summer", () => {
		assert.strictEqual(
			momentOf("2027-01-15T09:00", "America/Los_Angeles"),
			Date.UTC(2027, 0, 15, 17),
		)
		assert.strictEqual(
			momentOf("2027-07-15T09:00", "America/Los_Angeles"),
			Date.UTC(2027, 6, 15, 16),
		)
		assert.strictEqual(momentOf("2027-01-15T09:00", "Europe/Berlin"), Date.UTC(2027, 0, 15, 8))
		assert.strictEqual(momentOf("2027-01-15T09:00", "UTC"), Date.UTC(2027, 0, 15, 9))
	})

	it("reads back as the time it was typed as", () => {
		for (const zone of ["America/Los_Angeles", "Europe/Berlin", "Asia/Kolkata", "UTC"]) {
			const at = momentOf("2027-03-14T02:30", zone)
			assert.isDefined(at)
			assert.strictEqual(localOf(at ?? 0, zone).slice(0, 10), "2027-03-14")
		}
		assert.strictEqual(
			localOf(Date.UTC(2027, 0, 15, 17), "America/Los_Angeles"),
			"2027-01-15T09:00",
		)
	})

	it("is nothing for a time or a zone that is none", () => {
		assert.isUndefined(momentOf("", "UTC"))
		assert.isUndefined(momentOf("soon", "UTC"))
		assert.isUndefined(momentOf("2027-01-15T09:00", "Not/AZone"))
	})
})
