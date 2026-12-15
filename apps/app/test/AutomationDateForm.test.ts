import { assert, describe, it } from "vitest"
import {
	BLANK_DATE,
	dateCauseWords,
	dateUnwritten,
	dateWords,
	offsetOf,
} from "../src/AutomationDateForm.ts"
import { edited, formOf } from "../src/AutomationForm.ts"

describe("a start by a record's date", () => {
	it("reads as a person says it", () => {
		assert.strictEqual(
			dateWords({
				kind: "date",
				on: "issue",
				field: "due",
				offset: -3780,
				timezone: "Europe/London",
			}),
			"3 days before an issue's due date, at 9:00 (Europe/London)",
		)
		assert.strictEqual(
			dateWords({ kind: "date", on: "project", field: "target", offset: 1440 + 600 }),
			"1 day after a project's target date, at 10:00 (UTC)",
		)
		assert.strictEqual(
			dateWords({ kind: "date", on: "issue", field: "updated_at", offset: 20_160 }),
			"14 days after an issue last changed",
		)
		assert.strictEqual(dateCauseWords("issue", "due"), "By an issue's due date")
	})

	it("says what isn't a length of time", () => {
		assert.strictEqual(offsetOf({ ...BLANK_DATE, amount: "x" }), undefined)
		assert.isNotNull(dateUnwritten({ ...BLANK_DATE, amount: "" }))
		assert.strictEqual(offsetOf({ ...BLANK_DATE, amount: "", side: "on" }), 540)
	})

	it("keeps to the dates the picked type of record has", () => {
		const read = formOf({
			trigger: { kind: "event", on: "message", conditions: [{ field: "author", is: "x" }] },
			start: "a",
			steps: { a: { kind: "agent", prompt: "x", next: null } },
			bot: "b",
			budget: 1,
		})
		assert.isTrue("form" in read)
		if (!("form" in read)) {
			return
		}
		const dated = edited(read.form, { _tag: "SetTrigger", field: "kind", value: "date" })
		assert.deepStrictEqual(
			[dated.trigger.on, dated.trigger.date.field, dated.trigger.conditions.length],
			["issue", "due", 0],
		)
		const onProject = edited(dated, { _tag: "SetTrigger", field: "on", value: "project" })
		assert.strictEqual(onProject.trigger.date.field, "target")
	})
})
