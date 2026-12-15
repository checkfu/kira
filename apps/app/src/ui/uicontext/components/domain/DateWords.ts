// Dates in plain words, as people type them after `@`: "today", "tomorrow 3pm", "in 3 days", "next
// friday", "end of month", "dec 25", "12/25", "2026-12-25 9:30", "remind me friday 9am". `readWhen`
// reads a phrase against an instant, in the reader's own time zone (the `Date` getters), and
// `dateMentions` turns what was typed into the editor's date and reminder options. No host.

/** An instant a phrase names. */
export interface When {
	readonly at: Date
	/** the phrase named a time of day, or a span of minutes or hours */
	readonly hasTime: boolean
}

const MONTHS = [
	"january",
	"february",
	"march",
	"april",
	"may",
	"june",
	"july",
	"august",
	"september",
	"october",
	"november",
	"december",
]
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

/** A month or weekday by its name or its first three or four letters ("sep", "sept", "thu", "thur"). */
const named = (list: ReadonlyArray<string>, word: string) =>
	word.length < 3
		? -1
		: list.findIndex((name) => name === word || (word.length <= 4 && name.startsWith(word)))

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const plusDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
/** The day, or null when it doesn't exist (Feb 30). */
const dayIn = (year: number, month: number, date: number) => {
	const d = new Date(year, month, date)
	return d.getFullYear() === year && d.getMonth() === month && d.getDate() === date ? d : null
}

/** A time of day in the phrase ("3pm", "9:30", "at noon"), and the phrase without it. */
const timeIn = (
	text: string,
): { readonly rest: string; readonly time?: { readonly h: number; readonly m: number } } => {
	const word = /(?:^| )(?:at )?(noon|midnight)(?= |$)/u.exec(text)
	if (word !== null) {
		return { rest: text.replace(word[0], " "), time: { h: word[1] === "noon" ? 12 : 0, m: 0 } }
	}
	const twelve = /(?:^| )(?:at )?(\d{1,2})(?::(\d{2}))? ?([ap])\.?m?\.?(?= |$)/u.exec(text)
	if (twelve !== null) {
		const h = Number(twelve[1])
		const m = Number(twelve[2] ?? 0)
		if (h < 1 || h > 12 || m > 59) {
			return { rest: text }
		}
		return {
			rest: text.replace(twelve[0], " "),
			time: { h: (h % 12) + (twelve[3] === "p" ? 12 : 0), m },
		}
	}
	const clock = /(?:^| )(?:at )?([01]?\d|2[0-3]):([0-5]\d)(?= |$)/u.exec(text)
	if (clock !== null) {
		return { rest: text.replace(clock[0], " "), time: { h: Number(clock[1]), m: Number(clock[2]) } }
	}
	return { rest: text }
}

/** The day a phrase without a time names, or null. */
const dayNamed = (phrase: string, today: Date): Date | null => {
	switch (phrase) {
		case "today":
			return today
		case "tomorrow":
		case "tmrw":
		case "tom":
			return plusDays(today, 1)
		case "yesterday":
			return plusDays(today, -1)
		case "next week":
			// the coming Monday
			return plusDays(today, (8 - today.getDay()) % 7 || 7)
		case "end of week":
			// this Friday, or today when it is one
			return plusDays(today, (5 - today.getDay() + 7) % 7)
		case "this weekend":
			return plusDays(today, (6 - today.getDay() + 7) % 7)
		case "next month":
			return new Date(today.getFullYear(), today.getMonth() + 1, 1)
		case "end of month":
			return new Date(today.getFullYear(), today.getMonth() + 1, 0)
	}
	const weekday = /^(next |this |on )?([a-z]{3,9})$/u.exec(phrase)
	const wd = weekday === null ? -1 : named(WEEKDAYS, weekday[2]!)
	if (weekday !== null && wd >= 0) {
		const ahead = (wd - today.getDay() + 7) % 7 || 7
		// "next friday" is next week's: past the coming one when that is still this week (weeks start Monday)
		const thisWeek = ((today.getDay() + 6) % 7) + ahead <= 6
		return plusDays(today, ahead + (weekday[1] === "next " && thisWeek ? 7 : 0))
	}
	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(phrase)
	if (iso !== null) {
		return dayIn(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
	}
	// with no year, a day that has passed is next year's
	const ahead = (month: number, date: number, year: string | undefined) => {
		const y =
			year === undefined ? today.getFullYear() : Number(year) + (year.length === 2 ? 2000 : 0)
		const d = dayIn(y, month, date)
		return d !== null && year === undefined && d < today ? dayIn(y + 1, month, date) : d
	}
	const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/u.exec(phrase)
	if (slash !== null) {
		return ahead(Number(slash[1]) - 1, Number(slash[2]), slash[3])
	}
	const monthFirst = /^(?:on )?([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/u.exec(
		phrase,
	)
	const dayFirst =
		/^(?:on )?(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? ([a-z]{3,9})\.?(?:,? (\d{4}))?$/u.exec(
			phrase,
		)
	const parts =
		monthFirst !== null
			? [monthFirst[1]!, monthFirst[2]!, monthFirst[3]]
			: dayFirst !== null
				? [dayFirst[2]!, dayFirst[1]!, dayFirst[3]]
				: null
	const month = parts === null ? -1 : named(MONTHS, parts[0]!)
	return parts === null || month < 0 ? null : ahead(month, Number(parts[1]), parts[2])
}

/**
 * The instant a phrase names at `now`, or null when it names none. A day with no time of day is
 * that day at 9:00 (`hasTime` false: a date keeps only the day). A time alone is the next time the
 * clock reads it.
 */
export const readWhen = (input: string, now: Date): When | null => {
	const text = input.trim().toLowerCase().replaceAll(/\s+/gu, " ")
	if (text === "") {
		return null
	}
	if (text === "now") {
		return { at: now, hasTime: true }
	}
	const span =
		/^(?:in )?(\d{1,3}|an?) ?(minutes?|mins?|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?)(?: from now)?$/u.exec(
			text,
		)
	if (span !== null && (text.startsWith("in ") || text.endsWith("from now") || /^\d/u.test(text))) {
		const n = /^\d/u.test(span[1]!) ? Number(span[1]) : 1
		const unit = span[2]!
		if (n < 1) {
			return null
		}
		if (unit.startsWith("mi")) {
			return { at: new Date(now.getTime() + n * 60_000), hasTime: true }
		}
		if (unit.startsWith("h")) {
			return { at: new Date(now.getTime() + n * 3_600_000), hasTime: true }
		}
		const today = day(now)
		const at = unit.startsWith("mo")
			? new Date(today.getFullYear(), today.getMonth() + n, today.getDate())
			: plusDays(today, unit.startsWith("w") ? n * 7 : n)
		return { at: new Date(at.getFullYear(), at.getMonth(), at.getDate(), 9), hasTime: false }
	}
	const { rest, time } = timeIn(text)
	const phrase = rest.replaceAll(/\s+/gu, " ").trim()
	const today = day(now)
	if (phrase === "" && time !== undefined) {
		const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), time.h, time.m)
		return { at: at > now ? at : plusDays(at, 1), hasTime: true }
	}
	const found = dayNamed(phrase, today)
	if (found === null) {
		return null
	}
	return time === undefined
		? { at: new Date(found.getFullYear(), found.getMonth(), found.getDate(), 9), hasTime: false }
		: {
				at: new Date(found.getFullYear(), found.getMonth(), found.getDate(), time.h, time.m),
				hasTime: true,
			}
}

const pad = (n: number) => String(n).padStart(2, "0")

/** The day as `YYYY-MM-DD`, in the reader's zone. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** "Dec 7", "Dec 7, 2027" in another year, with the time ("Dec 7, 3:00 PM") when one was named. */
export const whenLabel = (when: When, now: Date, locale?: string) => {
	const date = new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
		...(when.at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
	}).format(when.at)
	return when.hasTime
		? `${date}, ${new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(when.at)}`
		: date
}

/** A date or a reminder the `@` menu offers: the editor's mention option, as data. */
export interface DateMention {
	/** "date": its id is the day (or the instant, when a time was named); "reminder": the instant */
	readonly kind: "date" | "reminder"
	readonly id: string
	readonly label: string
	/** the words that name it: what was typed, or a suggestion */
	readonly detail: string
	/** a calendar for a date, an alarm clock for a reminder */
	readonly icon: string
}

const dateOf = (when: When, now: Date, words: string, locale?: string): DateMention => ({
	kind: "date",
	id: when.hasTime ? when.at.toISOString() : isoDay(when.at),
	label: whenLabel(when, now, locale),
	detail: words,
	icon: "📅",
})
const reminderOf = (when: When, now: Date, words: string, locale?: string): DateMention => ({
	kind: "reminder",
	id: when.at.toISOString(),
	label: whenLabel({ at: when.at, hasTime: true }, now, locale),
	detail: words,
	icon: "⏰",
})

/** What `@` offers before anything is typed, and what a typed start ("tom", "rem") finishes. */
const SUGGESTED = ["today", "tomorrow", "next week", "remind me tomorrow", "remind me next week"]

const optionsFor = (
	phrase: string,
	now: Date,
	reminders: boolean,
	locale?: string,
): ReadonlyArray<DateMention> => {
	const remind = /^remind(?: me)?(?: (?:on|at|in)(?= ))? ?(.*)$/u.exec(phrase)
	if (remind !== null) {
		const when = readWhen(remind[1] ?? "", now)
		return reminders && when !== null && when.at > now
			? [reminderOf(when, now, phrase, locale)]
			: []
	}
	const when = readWhen(phrase, now)
	return when === null ? [] : [dateOf(when, now, phrase, locale)]
}

/**
 * The dates (and, with `reminders`, the reminders) the `@` menu offers for what was typed after it:
 * a few suggestions with nothing typed, the date a phrase names, or the suggestions it starts.
 */
export const dateMentions = (
	query: string,
	now: Date,
	options: { readonly reminders?: boolean; readonly locale?: string } = {},
): ReadonlyArray<DateMention> => {
	const typed = query.trim().toLowerCase().replaceAll(/\s+/gu, " ")
	const reminders = options.reminders === true
	const suggested = SUGGESTED.filter((phrase) => reminders || !phrase.startsWith("remind"))
	if (typed === "") {
		return suggested.flatMap((phrase) => optionsFor(phrase, now, reminders, options.locale))
	}
	const found = optionsFor(typed, now, reminders, options.locale)
	if (found.length > 0) {
		return found
	}
	return typed.length < 2
		? []
		: suggested
				.filter((phrase) => phrase.startsWith(typed))
				.flatMap((phrase) => optionsFor(phrase, now, reminders, options.locale))
}

/**
 * A reminder in words, split into what and when: "to review the deck tomorrow at 9am", "in 20
 * minutes check the build", "me on friday to call Sam". The longest phrase at the end, or else at the
 * start, that names a time wins; null when none does or nothing is left to remind of.
 */
export const readReminder = (
	input: string,
	now: Date,
): { readonly what: string; readonly when: When } | null => {
	const words = input
		.trim()
		.split(/\s+/u)
		.filter((w) => w !== "")
	const what = (rest: ReadonlyArray<string>) =>
		rest
			.join(" ")
			.replace(/^me\b\s*/iu, "")
			.replace(/^to\b\s*/iu, "")
			.replace(/\s+(?:at|on|in)$/iu, "")
			.trim()
	const found = (from: number, to: number) => {
		const when = readWhen(words.slice(from, to).join(" "), now)
		if (when === null || when.at <= now) {
			return null
		}
		const rest = what([...words.slice(0, from), ...words.slice(to)])
		return rest === "" ? null : { what: rest, when }
	}
	for (let start = 0; start < words.length; start++) {
		const end = found(start, words.length)
		if (end !== null) {
			return end
		}
	}
	const lead = words[0]?.toLowerCase() === "me" ? 1 : 0
	for (let stop = words.length - 1; stop > lead; stop--) {
		const begin = found(lead, stop)
		if (begin !== null) {
			return begin
		}
	}
	return null
}
