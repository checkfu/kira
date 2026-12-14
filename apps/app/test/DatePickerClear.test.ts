import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import {
	DatePicker,
	DatePickerEvents,
	datePickerTrigger,
} from "../src/ui/uicontext/components/DatePicker.ts"
import {
	AnchorToField,
	focusControl,
	focusInto,
} from "../src/ui/uicontext/components/dates/CalendarParts.ts"

// A picker opened from a trigger (a property row, a chip) has no field to empty: its calendar
// offers Clear while a day is set, and Clear takes the day off and closes it.

/** A trigger picker holding `value`, opened from its own button. */
const picker = (value: "2027-03-31" | null) =>
	HtmlScene.make(
		DatePicker,
		{ value, today: "2026-12-14", label: "Due date", id: "due", look: "trigger" },
		{
			slots: (h) => ({
				trigger: h.button.attrs({ ...datePickerTrigger("due"), "aria-label": "Due date" }),
			}),
		},
	)

const opened = (
	value: "2027-03-31" | null,
	work: (s: Effect.Success<ReturnType<typeof picker>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(picker(value), (s) => {
				s.expectMount(Locator.attr("id", "due-calendar"), AnchorToField({ field: "due" }))
					.click(HtmlLocator.role("button", { name: "Due date" }))
					.expectExact(focusInto("due-calendar"))
					.resolve(focusInto("due-calendar"), undefined)
				work(s)
			}),
		),
	)

describe("a trigger date picker's Clear", () => {
	it("takes the day off, closes the calendar and gives focus back to the trigger", () => {
		opened("2027-03-31", (s) => {
			s.click(HtmlLocator.role("button", { name: "Clear" }))
				.emitted(DatePickerEvents.Picked({ value: null }))
				.expectExact(focusControl("due"))
				.resolve(focusControl("due"), undefined)
				// closed: what was in its calendar is hidden again
				.expect(HtmlLocator.role("button", { name: "Clear" }))
				.toBeAbsent()
		})
	})

	it("is not offered while no day is set", () => {
		opened(null, (s) => {
			s.expect(HtmlLocator.role("button", { name: "Clear" })).toBeAbsent()
		})
	})
})
