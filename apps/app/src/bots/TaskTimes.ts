// How a task's time is said on its form: every so many minutes or hours, on a day of the month, or
// once at a date and time in a zone. Each makes the schedule line the board keeps; the board reads
// the line back to the form, so what was set can be changed.

/** How the form says when: a day or days (a time of day on them), or one of these. */
export type Repeat = "minutes" | "hours" | "monthly" | "once"
export const REPEATS: ReadonlyArray<Repeat> = ["minutes", "hours", "monthly", "once"]

/** The most and least the form's numbers take. */
export const EVERY_MINUTES = { least: 5, most: 59 } as const
export const EVERY_HOURS = { least: 1, most: 23 } as const

/** A whole number a field holds, within bounds; undefined for anything else. */
export const wholeIn = (text: string, least: number, most: number): number | undefined => {
	const value = Number(text.trim())
	return text.trim() !== "" && Number.isInteger(value) && value >= least && value <= most
		? value
		: undefined
}

/** The line for every N minutes, or undefined for a number the board would refuse. */
export const everyMinutes = (n: string): string | undefined => {
	const value = wholeIn(n, EVERY_MINUTES.least, EVERY_MINUTES.most)
	return value === undefined ? undefined : `*/${value} * * * *`
}

/** The line for every N hours, on the hour. */
export const everyHours = (n: string): string | undefined => {
	const value = wholeIn(n, EVERY_HOURS.least, EVERY_HOURS.most)
	return value === undefined ? undefined : `0 */${value} * * *`
}

/** The line for a day of the month (1 to 31) at a time ("09:30"). */
export const monthlyOn = (day: string, time: string): string | undefined => {
	const value = wholeIn(day, 1, 31)
	const [hour = "9", minute = "0"] = time.split(":")
	return value === undefined ? undefined : `${Number(minute)} ${Number(hour)} ${value} * *`
}

/** How far a zone is ahead of UTC at a moment, in ms: what its clock reads, less UTC's. */
const offsetOf = (at: number, timeZone: string): number => {
	const parts = new Intl.DateTimeFormat("en-US", {
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
		hourCycle: "h23",
		timeZone,
	}).formatToParts(at)
	const part = (type: string) => Number(parts.find((each) => each.type === type)?.value ?? "0")
	const shown = Date.UTC(
		part("year"),
		part("month") - 1,
		part("day"),
		part("hour"),
		part("minute"),
		part("second"),
	)
	return shown - Math.floor(at / 1000) * 1000
}

/**
 * The moment a date ("2026-12-20") and a time ("14:30") are in a zone, in ms; undefined for a
 * date or time that isn't one, or a zone that isn't. A time the clock skips or repeats is the first.
 */
export const momentIn = (date: string, time: string, timeZone: string): number | undefined => {
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || !/^\d{1,2}:\d{2}$/u.test(time)) {
		return undefined
	}
	const asUtc = Date.parse(`${date}T${time.padStart(5, "0")}:00Z`)
	if (Number.isNaN(asUtc)) {
		return undefined
	}
	try {
		// what the zone's clock reads at the guess tells how far off it is; once more settles it across a change
		const first = asUtc - offsetOf(asUtc, timeZone)
		return asUtc - offsetOf(first, timeZone)
	} catch {
		return undefined
	}
}

/** A schedule line back as one of these, to open on the form; undefined for one it doesn't make. */
export const repeatOf = (
	cron: string,
):
	| { readonly repeat: "minutes"; readonly every: string }
	| { readonly repeat: "hours"; readonly every: string }
	| { readonly repeat: "monthly"; readonly day: string; readonly time: string }
	| undefined => {
	const line = cron.trim()
	const minutes = /^\*\/(\d{1,2}) \* \* \* \*$/u.exec(line)
	if (minutes !== null) {
		return { repeat: "minutes", every: minutes[1] ?? "5" }
	}
	const hours = /^0 \*\/(\d{1,2}) \* \* \*$/u.exec(line)
	if (hours !== null) {
		return { repeat: "hours", every: hours[1] ?? "1" }
	}
	const monthly = /^(\d{1,2}) (\d{1,2}) (\d{1,2}) \* \*$/u.exec(line)
	if (monthly !== null) {
		const [, minute = "0", hour = "0", day = "1"] = monthly
		return { repeat: "monthly", day, time: `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}` }
	}
	return undefined
}

/** A schedule line of these in words, or undefined for one that is not. */
export const repeatWords = (
	cron: string,
	atOf: (hour: string, minute: string) => string,
): string | undefined => {
	const found = repeatOf(cron)
	if (found === undefined) {
		return undefined
	}
	if (found.repeat === "minutes") {
		return `Every ${found.every} minutes`
	}
	if (found.repeat === "hours") {
		return found.every === "1" ? "Every hour" : `Every ${found.every} hours`
	}
	const [hour = "0", minute = "0"] = found.time.split(":")
	return `Monthly on day ${found.day} at ${atOf(hour, minute)}`
}

/** The zones a person may pick: the browser's own list, with theirs always among them. */
export const zonesFor = (own: string): ReadonlyArray<string> => {
	try {
		const known = Intl.supportedValuesOf("timeZone")
		return known.includes(own) ? known : [own, ...known]
	} catch {
		return [own]
	}
}
