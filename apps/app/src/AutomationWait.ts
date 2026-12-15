import { Schema } from "effect"

// How long a wait step waits, as a person says it: a number and a unit. It is kept in seconds.

export const WAIT_UNITS = ["seconds", "minutes", "hours", "days"] as const
export const WaitUnit = Schema.Literals(WAIT_UNITS)
export type WaitUnit = typeof WaitUnit.Type

/** How many seconds are in one of each unit. */
const SECONDS_IN = {
	seconds: 1,
	minutes: 60,
	hours: 3600,
	days: 86_400,
} as const satisfies Readonly<Record<WaitUnit, number>>

/** Each unit as a person is offered it. */
export const WAIT_UNIT_WORDS = [
	["seconds", "seconds"],
	["minutes", "minutes"],
	["hours", "hours"],
	["days", "days"],
] as const

/** Whether a text is a whole number of seconds, as the step keeps it. */
const wholeSeconds = (text: string): number | undefined => {
	const seconds = Number(text.trim())
	return text.trim() !== "" && Number.isInteger(seconds) && seconds >= 1 ? seconds : undefined
}

/** A wait as a person writes it: a number, and what it counts. */
export interface WaitParts {
	readonly amount: string
	readonly unit: WaitUnit
}

/**
 * The number and unit a wait reads as: the unit its person chose while it divides the seconds, else
 * the largest that does. A text that is not a number of seconds stays as it was, in seconds.
 */
export const waitParts = (seconds: string, chosen: WaitUnit | undefined): WaitParts => {
	const whole = wholeSeconds(seconds)
	if (whole === undefined) {
		return { amount: seconds, unit: chosen ?? "seconds" }
	}
	const unit =
		chosen !== undefined && whole % SECONDS_IN[chosen] === 0
			? chosen
			: (([...WAIT_UNITS].reverse().find((each) => whole % SECONDS_IN[each] === 0) ??
					"seconds") satisfies WaitUnit)
	return { amount: String(whole / SECONDS_IN[unit]), unit }
}

/** How long a wait waits, as a person says it: "2 hours", "90 seconds". */
export const waitWords = (seconds: string, chosen?: WaitUnit): string => {
	const { amount, unit } = waitParts(seconds, chosen)
	return `${amount} ${amount === "1" ? unit.slice(0, -1) : unit}`
}

/** The seconds a number of a unit is; the text as it was typed when it is not a number. */
export const waitSeconds = (amount: string, unit: WaitUnit): string => {
	const typed = Number(amount.trim())
	return amount.trim() === "" || !Number.isFinite(typed) ? amount : String(typed * SECONDS_IN[unit])
}
