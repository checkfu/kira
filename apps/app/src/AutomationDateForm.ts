import { DATE_FIELDS, DateField, DateOn, isDayField } from "@kira/board/AutomationDates"
import type { DateAsked } from "@kira/board/AutomationDates"
import { an } from "@kira/board/Automations"
import { Schema } from "effect"

// A date trigger as a person fills it in and reads it: "3 days before its due date, at 9:00",
// "14 days after it last changed". The definition holds one offset in minutes; here it is an
// amount, a side and, for a calendar day, a time of day.

const MINUTES = { minutes: 1, hours: 60, days: 24 * 60 } as const
const DAY = MINUTES.days

export const DATE_UNITS = ["days", "hours", "minutes"] as const
export const DATE_SIDES = ["before", "on", "after"] as const

/** The date a trigger waits for, as typed. */
export const FormDate = Schema.Struct({
	field: DateField,
	/** how many, as typed; nothing for "on" a day */
	amount: Schema.String,
	/** what it counts: a calendar day always counts days */
	unit: Schema.Literals(DATE_UNITS),
	/** a calendar day only: a moment kira writes is always waited on after it */
	side: Schema.Literals(DATE_SIDES),
	/** a calendar day only: the time of day it starts, "09:00" */
	time: Schema.String,
})
export type FormDate = typeof FormDate.Type

export const BLANK_DATE: FormDate = {
	field: "due",
	amount: "3",
	unit: "days",
	side: "before",
	time: "09:00",
}

/** The type of record a date is on: the one picked, when its records hold a date. */
export const dateOn = (on: string): DateOn => DateOn.literals.find((each) => each === on) ?? "issue"

/** The same date on another type of record: its field kept where those records have it. */
export const dateFor = (date: FormDate, on: DateOn): FormDate => {
	const [first = "updated_at"] = DATE_FIELDS[on]
	return DATE_FIELDS[on].includes(date.field) ? date : { ...date, field: first }
}

/** A definition's date as the form holds it. */
export const formDate = (asked: Pick<DateAsked, "field" | "offset">): FormDate => {
	const { field, offset } = asked
	if (isDayField(field)) {
		const days = Math.floor(offset / DAY)
		const time = offset - days * DAY
		return {
			field,
			amount: String(Math.abs(days)),
			unit: "days",
			side: days < 0 ? "before" : days > 0 ? "after" : "on",
			time: `${String(Math.floor(time / 60)).padStart(2, "0")}:${String(time % 60).padStart(2, "0")}`,
		}
	}
	const unit = DATE_UNITS.find((each) => offset !== 0 && offset % MINUTES[each] === 0) ?? "days"
	return { ...BLANK_DATE, field, amount: String(offset / MINUTES[unit]), unit, side: "after" }
}

/** The offset in minutes the form says; undefined while its amount or time isn't one. */
export const offsetOf = (date: FormDate): number | undefined => {
	const amount = date.amount.trim() === "" ? Number.NaN : Number(date.amount)
	const whole = Number.isInteger(amount) && amount >= 0
	if (!isDayField(date.field)) {
		return whole ? amount * MINUTES[date.unit] : undefined
	}
	const time = /^(\d{2}):(\d{2})$/u.exec(date.time)
	if (time === null || (date.side !== "on" && !whole)) {
		return undefined
	}
	const days = date.side === "on" ? 0 : date.side === "before" ? -amount : amount
	return days * DAY + Number(time[1]) * 60 + Number(time[2])
}

/** Why the form's date can't be written; null when it can. */
export const dateUnwritten = (date: FormDate): string | null =>
	offsetOf(date) === undefined
		? isDayField(date.field)
			? "Say how many days from the date it starts, a whole number, and at what time."
			: "Say how long after it starts, a whole number."
		: null

/** Each date as the end of a sentence about its record: "3 days before its due date". */
export const ITS_DATE: Readonly<Record<DateField, string>> = {
	due: "its due date",
	start: "its start date",
	target: "its target date",
	created_at: "it was made",
	updated_at: "it last changed",
}

/** "an issue's due date", "an issue last changed" */
const dateOf = (on: DateOn, field: DateField): string =>
	isDayField(field)
		? `${an(on)}'s ${ITS_DATE[field].replace("its ", "")}`
		: `${an(on)} ${ITS_DATE[field].replace("it ", "")}`

/** How a date trigger reads: "3 days before an issue's due date, at 9:00 (Europe/London)". */
export const dateWords = (asked: DateAsked): string => {
	const { amount, unit, side, time } = formDate(asked)
	const named = dateOf(asked.on, asked.field)
	const long = `${amount} ${amount === "1" ? unit.slice(0, -1) : unit}`
	if (!isDayField(asked.field)) {
		return amount === "0" ? `When ${named}` : `${long} after ${named}`
	}
	const at = `at ${time.replace(/^0(?=\d:)/u, "")} (${asked.timezone ?? "UTC"})`
	return side === "on" ? `On ${named}, ${at}` : `${long} ${side} ${named}, ${at}`
}

/** What started a run by a date: "By an issue's due date", "Time since an issue last changed". */
export const dateCauseWords = (type: string, field: string): string => {
	const known = DateField.literals.find((each) => each === field)
	if (known === undefined) {
		return "By a date"
	}
	return `${isDayField(known) ? "By" : "Time since"} ${dateOf(dateOn(type), known)}`
}
