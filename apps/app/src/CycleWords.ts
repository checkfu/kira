import { CYCLE_NAME_MOST, cycleStands } from "@kira/board/Cycles"
import { Day } from "@kira/board/Values"
import { Schema } from "effect"
import { dayLabel, dayFromIso, dayToIso } from "./Dates.ts"
import type { CycleListed } from "./Kira.ts"
import { addDays } from "./ui/uicontext/components/dates/DateMath.ts"

// What a cycle is called where it is read: its days, where it stands, and how far along it is. And
// what a new one starts as.

export const NAME_REFUSED = `A cycle's name is 1 to ${CYCLE_NAME_MOST} characters.`

/** "Jan 4 to Jan 17". */
export const daysWords = ({ start, end }: Pick<CycleListed, "start" | "end">): string =>
	`${dayLabel(start) ?? ""} to ${dayLabel(end) ?? ""}`

/** Where it stands today, in a word or two. */
export const standsWords = (cycle: CycleListed, today: Day): string => {
	switch (cycleStands(cycle, today)) {
		case "coming":
			return "Coming"
		case "going":
			return "Now"
		case "over":
			return "Ended, not closed"
		case "closed":
			return "Closed"
	}
}

/** "7 of 12 points": what is finished, of what is planned; the estimates of its issues. */
export const pointsWords = ({ points, pointsDone }: CycleListed): string =>
	`${pointsDone} of ${points} ${points === 1 ? "point" : "points"}`

/** How long a new cycle is until its days are picked: two weeks, its last day in it. */
const NEW_DAYS = 14

const dayOn = (day: Day, days: number): Day => {
	const iso = dayToIso(day)
	return iso === null ? day : (dayFromIso(addDays(iso, days)) ?? day)
}

interface CycleDays {
	readonly start: Day
	readonly end: Day
}

const DAY = 24 * 60 * 60_000
const daysBetween = ({ start, end }: CycleDays): number =>
	Math.round((Date.parse(dayToIso(end) ?? "") - Date.parse(dayToIso(start) ?? "")) / DAY)

/** The days once one of them is picked: a first day takes the last along, the cycle as long as it was. */
export const daysWith = (days: CycleDays, which: "start" | "end", day: Day): CycleDays =>
	which === "end"
		? { ...days, end: day }
		: { start: day, end: dayOn(day, Math.max(0, daysBetween(days))) }

/** Keep the last interval for moving the end along while either field is incomplete. */
export const DraftDays = Schema.Struct({
	start: Day,
	end: Day,
	incomplete: Schema.Array(Schema.Literals(["start", "end"])),
})

export const pickedDay = (
	days: typeof DraftDays.Type,
	which: "start" | "end",
	value: string | null,
) => {
	const day = dayFromIso(value)
	const others = days.incomplete.filter((part) => part !== which)
	return day === null
		? { ...days, incomplete: [...others, which] }
		: { ...daysWith(days, which, day), incomplete: others }
}

export const cycleDayProps = (days: typeof DraftDays.Type, which: "start" | "end") => ({
	value: days.incomplete.includes(which) ? null : dayToIso(days[which]),
	required: true,
	clearable: false,
	reportIncomplete: true,
})

/** What a new cycle is offered as: the next number, two weeks from the day after the last one ends. */
export const nextCycle = (cycles: ReadonlyArray<CycleListed>, today: Day) => {
	const last = cycles.reduce((latest, { end }) => Math.max(latest, end), 0)
	const start = last < today ? today : dayOn(last, 1)
	const taken = new Set(cycles.map(({ name }) => name.toLowerCase()))
	let number = cycles.length + 1
	while (taken.has(`cycle ${number}`)) {
		number += 1
	}
	return { name: `Cycle ${number}`, start, end: dayOn(start, NEW_DAYS - 1) }
}
