import * as stylex from "@stylexjs/stylex"
import { DATE_FIELDS, isDayField } from "@kira/board/AutomationDates"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { dateOn, ITS_DATE } from "./AutomationDateForm.ts"
import type { FormEdit, FormTrigger } from "./AutomationForm.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The builder's line for a start by a record's date, read left to right as a sentence: an issue,
// 3, days before, its due date, at 9:00. A moment kira writes itself (made, last changed) is only
// ever waited on after it, in days, hours or minutes.

const styles = stylex.create({
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	/** a control as wide as what it says, in a line of them */
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	amount: { inlineSize: "5rem" },
	zone: { inlineSize: "12rem", maxInlineSize: "100%" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const RECORD_WORDS = [
	["issue", "An issue"],
	["project", "A project"],
	["doc", "A doc"],
	["row", "A table row"],
] as const

const SIDE_WORDS = [
	["before", "days before"],
	["on", "on"],
	["after", "days after"],
] as const

const UNIT_WORDS = [
	["days", "days after"],
	["hours", "hours after"],
	["minutes", "minutes after"],
] as const

const options = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<readonly [string, string]>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

export const DatePart = <M>(
	h: Html.H<M>,
	trigger: FormTrigger,
	edit: (edit: FormEdit) => M,
): ReadonlyArray<View.Content<M>> => {
	const { date } = trigger
	const on = dateOn(trigger.on)
	const day = isDayField(date.field)
	const set = (field: Extract<FormEdit, { _tag: "SetDate" }>["field"]) => (value: string) =>
		edit({ _tag: "SetDate", field, value })
	const pick = (
		label: string,
		all: ReadonlyArray<readonly [string, string]>,
		picked: string,
		change: (value: string) => M,
	) =>
		Select(h, { style: styles.fit })
			.attrs({ "aria-label": label })
			.on("change", ({ value }) => change(value))
			.children(options(h, all, picked))
	return [
		h.div.attrs(sx(styles.row)).children(
			pick("Which records", RECORD_WORDS, on, (value) =>
				edit({ _tag: "SetTrigger", field: "on", value }),
			),
			!(day && date.side === "on") &&
				Input(h, { style: styles.amount })
					.attrs({ type: "number", min: "0", step: "1", "aria-label": "How many" })
					.value(date.amount)
					.on("input", ({ value }) => set("amount")(value)),
			day
				? pick("Before or after", SIDE_WORDS, date.side, set("side"))
				: pick("Counted in", UNIT_WORDS, date.unit, set("unit")),
			pick(
				"Which date",
				DATE_FIELDS[on].map((field) => [field, ITS_DATE[field]] as const),
				date.field,
				set("field"),
			),
			day && [
				h.span.attrs(sx(styles.note)).children("at"),
				Input(h, { style: styles.fit })
					.attrs({ type: "time", "aria-label": "At" })
					.value(date.time)
					.on("input", ({ value }) => set("time")(value)),
				Input(h, { style: styles.zone })
					.attrs({ spellcheck: "false", "aria-label": "Time zone" })
					.value(trigger.timezone)
					.on("input", ({ value }) => edit({ _tag: "SetTrigger", field: "timezone", value })),
			],
		),
		h.p
			.attrs(sx(styles.note))
			.children(
				day
					? "One run for each, once for each date: moving the date starts another."
					: date.field === "updated_at"
						? "One run for each that nobody has changed for that long. A change starts the wait again."
						: "One run for each, once.",
			),
	]
}
