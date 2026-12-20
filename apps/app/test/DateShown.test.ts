import { describe, expect, it } from "vitest"
import { formatDate } from "../src/ui/uicontext/components/domain/RecordQuery.ts"

// SEEN in a browser: a table's date cell showed "Feb 1" for a day in 2020, so a date from years ago
// looked like one of this year.

const year = new Date().getFullYear()

describe("a date as a table shows it", () => {
	it("says the year when the date is not this year's", () => {
		expect(formatDate("2020-03-04", "en")).toContain("2020")
		expect(formatDate(`${year + 3}-03-04`, "en")).toContain(String(year + 3))
	})

	it("leaves the year out for a date of this year", () => {
		expect(formatDate(`${year}-03-04`, "en")).not.toContain(String(year))
	})

	it("keeps the words it was asked for, whatever the year", () => {
		expect(formatDate("2020-03-04", "en", { weekday: "long" })).not.toContain("2020")
	})
})
