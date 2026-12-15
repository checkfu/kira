import type { Trigger } from "@kira/board/Automations"
import type { Repeat } from "@kira/board/Repeats"
import { Schema } from "effect"
import { cronWords } from "./ScheduleWords.ts"

// How an issue repeats, as its dialog asks it and as the issue's page says it. A cron line alone
// cannot say "every other week", so a longer wait is a slot each week, or month, with the ones that
// come too soon after the last left out (`apart`).

const Unit = Schema.Literals(["days", "weeks", "months"])
export type Unit = typeof Unit.Type
export const UNITS: ReadonlyArray<readonly [Unit, string]> = [
	["days", "days"],
	["weeks", "weeks"],
	["months", "months"],
]

/** When the next one is filed, as it is being picked. */
const RepeatPick = Schema.Union([
	Schema.TaggedStruct("Every", {
		/** as typed */
		count: Schema.String,
		unit: Unit,
		/** the time of day: "09:00" */
		time: Schema.String,
		/** 0 (Sunday) to 6, for weeks */
		weekday: Schema.Int,
		/** 1 to 31, for months: a shorter month has it on its last day */
		day: Schema.Int,
		skipOpen: Schema.Boolean,
	}),
	Schema.TaggedStruct("WhenDone", {}),
])
export type Every = Extract<typeof RepeatPick.Type, { readonly _tag: "Every" }>

export const RepeatForm = Schema.Struct({
	when: RepeatPick,
	/** days after it is filed, or null for no due day */
	dueIn: Schema.NullOr(Schema.Int),
	/** the bot it runs as, once one is picked; the first that can run one until then */
	bot: Schema.NullOr(Schema.String),
})
export type RepeatForm = typeof RepeatForm.Type

/** The last day every month has: a later one falls on the last day of a month without it. */
const IN_EVERY_MONTH = 28

/** The days of the month to pick from. */
export const MONTH_DAYS: ReadonlyArray<readonly [string, string]> = Array.from(
	{ length: 31 },
	(_, index) => {
		const day = index + 1
		return [String(day), day > IN_EVERY_MONTH ? `${day}, or the last day` : String(day)]
	},
)

/** What the dialog opens as: every week, on this day of it. */
export const everyWeek = (now: Date): Every => ({
	_tag: "Every",
	count: "1",
	unit: "weeks",
	time: "09:00",
	weekday: now.getDay(),
	day: now.getDate(),
	skipOpen: true,
})

/** The most of each that fits in a year. */
const MOST = { days: 365, weeks: 52, months: 12 } as const satisfies Readonly<Record<Unit, number>>
const MONTH = 365 / 12

/** The days that must pass since the last one, where the cron line alone comes too often. */
const apartOf = (unit: Unit, count: number): number | null => {
	if (count === 1) {
		return null
	}
	switch (unit) {
		case "days":
			return count
		case "weeks":
			return count * 7
		case "months":
			// half a month short: months differ in length, and the slot before is a whole one sooner
			return Math.round((count - 0.5) * MONTH)
	}
}

/** The repeat a form asks for, or what is missing from it. */
export const repeatOf = (
	form: RepeatForm,
	timezone: string,
): { readonly repeat: Repeat } | { readonly missing: string } => {
	const { when, dueIn } = form
	if (when._tag === "WhenDone") {
		// one reopened and done again files nothing while the one after it is still open
		return { repeat: { when: { _tag: "WhenDone", timezone }, whileOpen: "skip", dueIn } }
	}
	const count = /^\d{1,3}$/u.test(when.count.trim()) ? Number(when.count) : 0
	if (count < 1 || count > MOST[when.unit]) {
		return { missing: `Say how often: 1 to ${MOST[when.unit]} ${when.unit}.` }
	}
	const [, hour, minute] = /^(\d{2}):(\d{2})/u.exec(when.time) ?? []
	if (hour === undefined || minute === undefined) {
		return { missing: "Say at what time." }
	}
	const at = `${Number(minute)} ${Number(hour)}`
	const days =
		when.unit === "days"
			? "* * *"
			: when.unit === "weeks"
				? `* * ${when.weekday}`
				: `${when.day}${when.day > IN_EVERY_MONTH ? "L" : ""} * *`
	return {
		repeat: {
			when: {
				_tag: "Scheduled",
				cron: `${at} ${days}`,
				timezone,
				apart: apartOf(when.unit, count),
			},
			whileOpen: when.skipOpen ? "skip" : "file",
			dueIn,
		},
	}
}

const ONCE = { days: "daily", weeks: "weekly", months: "monthly" } as const satisfies Readonly<
	Record<Unit, string>
>

/** What an issue's page says: "Repeats weekly", "Repeats every 2 weeks", "Repeats when done". */
export const repeatsWords = (trigger: Trigger, apart: number | null): string => {
	if (trigger.kind !== "schedule") {
		return trigger.kind === "event" ? "Repeats when done" : "Repeats"
	}
	const [, , day = "", , week = ""] = trigger.cron.trim().split(/\s+/u)
	const unit: Unit | undefined =
		day === "*" && week === "*"
			? "days"
			: day === "*" && /^\d$/u.test(week)
				? "weeks"
				: /^\d+L?$/u.test(day) && week === "*"
					? "months"
					: undefined
	// its schedule was changed on its own page, to one this dialog does not make
	if (unit === undefined) {
		return `Repeats ${cronWords(trigger.cron)}`
	}
	if (apart === null) {
		return `Repeats ${ONCE[unit]}`
	}
	const count =
		unit === "days"
			? apart
			: unit === "weeks"
				? Math.round(apart / 7)
				: Math.round(apart / MONTH + 0.5)
	return `Repeats every ${count} ${unit}`
}

/** When an issue is due, counted from the day it is filed, as it is picked. */
export const DUE_CHOICES: ReadonlyArray<readonly [number | null, string]> = [
	[null, "No due date"],
	[0, "The same day"],
	[1, "The day after"],
	...[2, 3, 5, 7, 14, 30].map((days) => [days, `${days} days after`] as const),
]

export const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
] as const
