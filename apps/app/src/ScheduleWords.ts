import { parseCron } from "@kira/board/Cron"

// A schedule's cron line as a person says it, and lists in words.

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** "a, b and c" */
export const listed = (words: ReadonlyArray<string>) =>
	words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`

/** A cron's days of the week in words, or null for a form it cannot say. */
const daysWords = (field: string): string | null => {
	if (field === "*") {
		return "day"
	}
	if (field === "1-5") {
		return "weekday"
	}
	if (field === "0,6" || field === "6,0") {
		return "weekend day"
	}
	const days = field.split(",").map((each) => DAYS[Number(each) % 7])
	return /^[0-7](,[0-7])*$/u.test(field) ? listed(days.filter((each) => each !== undefined)) : null
}

/**
 * A schedule as a person says it: "every weekday at 9:00". The forms a person picks are said in
 * words; any other line, and one naming no time, is shown as it is.
 */
export const cronWords = (cron: string): string => {
	if (parseCron(cron) === undefined) {
		return `on the cron schedule ${cron.trim()}`
	}
	const [minute = "", hour = "", day = "", month = "", week = ""] = cron.trim().split(/\s+/u)
	const every = /^\*\/(\d+)$/u.exec(minute)
	if (every !== null && hour === "*" && day === "*" && month === "*" && week === "*") {
		return `every ${every[1]} minutes`
	}
	if (/^\d+$/u.test(minute) && hour === "*" && day === "*" && month === "*" && week === "*") {
		return Number(minute) === 0 ? "every hour" : `every hour at ${minute} past`
	}
	if (/^\d+$/u.test(minute) && /^\d+$/u.test(hour) && month === "*") {
		const at = `${Number(hour)}:${minute.padStart(2, "0")}`
		if (day === "*") {
			const days = daysWords(week)
			if (days !== null) {
				return `every ${days} at ${at}`
			}
		} else if (/^\d+$/u.test(day) && week === "*") {
			return `on day ${Number(day)} of every month at ${at}`
		} else if (/^\d+L$/u.test(day) && week === "*") {
			return day === "31L"
				? `on the last day of every month at ${at}`
				: `on day ${day.slice(0, -1)} of every month, or its last day, at ${at}`
		}
	}
	return `on the cron schedule ${cron.trim()}`
}

/** Words that start a line: "an issue" is "An issue". */
export const capitalized = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`
