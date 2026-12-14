import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import {
	DatePicker,
	DatePickerEvents,
	datePickerTrigger,
} from "../src/ui/uicontext/components/DatePicker.ts"
import { AnchorToField, focusInto } from "../src/ui/uicontext/components/dates/CalendarParts.ts"

// A day picker opened from a trigger asks "Type a date, like “next fri”": what is typed at once
// goes into that field, not to the calendar's days, where a space picks the day in focus.

/** The field that takes typed words, as the popup draws it. */
const typed = HtmlLocator.role("textbox", { name: "Type a date" })

const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () =>
	HtmlScene.make(
		DatePicker,
		{ value: null, today: "2026-12-14", label: "Due date", id: "due", look: "trigger" },
		{
			slots: (h) => ({
				trigger: h.button.attrs({ ...datePickerTrigger("due"), "aria-label": "Due date" }),
			}),
		},
	)

describe("a trigger date picker, typed into", () => {
	it("opens with its type-a-date field taking the focus, and next fri typed and entered is next Friday", () => {
		scene((s) => {
			s.expectMount(Locator.attr("id", "due-calendar"), AnchorToField({ field: "due" }))
				.click(HtmlLocator.role("button", { name: "Due date" }))
				// what the popup focuses as it opens: the field marked for it, before any day
				.expectExact(focusInto("due-calendar"))
				.resolve(focusInto("due-calendar"), undefined)
				.expect(typed)
				.toHaveAttribute("data-autofocus")
				.type(typed, "next fri")
				.keydown(typed, "Enter")
				// on Monday the 14th, the kit reads "next fri" as next week's Friday; never today
				.emitted(DatePickerEvents.Picked({ value: "2026-12-25" }))
		})
	})
})
