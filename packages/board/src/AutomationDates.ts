import { Schema } from "effect"
import { dayStart, isZone } from "./Cron.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// An automation that starts by a date a record holds: three days before an issue is due, the day
// after a project's target, fourteen days after an issue last changed. A date is a moment once its
// offset is added. Here is which dates each type of record holds, and which records' moments fall
// in a stretch of time; Automations.ts admits their runs.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** The furthest from its date a run may start, in minutes: two years, before or after. */
export const DATE_OFFSET_MOST = 2 * 366 * 24 * 60
/** How far back a moment missed while nothing was awake is still taken: two days. */
export const DATES_FROM = 2 * DAY
/** How often the dates of one automation are looked at: once a minute. */
export const DATES_EVERY = MINUTE

/** The types of record that hold a date a run may start by. */
export const DateOn = Schema.Literals(["issue", "project", "doc", "row"])
export type DateOn = typeof DateOn.Type

/** A date a record holds: a calendar day, or a moment Kira writes itself. */
export const DateField = Schema.Literals(["due", "start", "target", "created_at", "updated_at"])
export type DateField = typeof DateField.Type

/** The dates each type of record holds, the one most asked for first. */
export const DATE_FIELDS: Readonly<Record<DateOn, ReadonlyArray<DateField>>> = {
	issue: ["due", "updated_at", "created_at"],
	project: ["target", "start", "updated_at", "created_at"],
	doc: ["updated_at", "created_at"],
	row: ["updated_at", "created_at"],
}

/** Whether a date is a calendar day, counted from its midnight, rather than a moment. */
export const isDayField = (field: DateField): boolean =>
	field === "due" || field === "start" || field === "target"

const TABLES: Readonly<Record<DateOn, string>> = {
	issue: "issues",
	project: "projects",
	doc: "docs",
	row: "data_rows",
}

/** What a date trigger says of its date; `Trigger` in Automations.ts adds the rest. */
export const DATE_TRIGGER = {
	kind: Schema.Literal("date"),
	on: DateOn,
	field: DateField,
	/** minutes from the date: before it when negative. A day's are counted from its midnight. */
	offset: Schema.Int.check(
		Schema.isBetween({ minimum: -DATE_OFFSET_MOST, maximum: DATE_OFFSET_MOST }),
	),
	/** the zone a day's midnight is in; left out, UTC */
	timezone: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
}

const Asked = Schema.Struct(DATE_TRIGGER)
/** The date a trigger waits for, whatever else it asks. */
export type DateAsked = typeof Asked.Type

/** Why a date trigger would never start. */
export const dateProblems = (asked: DateAsked): ReadonlyArray<string> => [
	...(DATE_FIELDS[asked.on].includes(asked.field)
		? []
		: [`It starts by ${asked.field}, which isn't a date its records have.`]),
	...(isZone(asked.timezone ?? "UTC") ? [] : ["Its time zone isn't one."]),
	...(!isDayField(asked.field) && asked.offset < 0
		? ["It starts before its record is made or changed, which can't be known: make it after."]
		: []),
]

/** A record whose moment came: its date as kept, and the moment that is, with the offset added. */
export interface Come {
	readonly id: string
	readonly value: number
	readonly moment: number
}

/** The calendar day of a moment in UTC, as a day is kept: 20261211. */
export const dayNumber = (at: number): number => {
	const day = new Date(at)
	return day.getUTCFullYear() * 10_000 + (day.getUTCMonth() + 1) * 100 + day.getUTCDate()
}

/** The moment a record's date is, with the trigger's offset added; undefined in no known zone. */
const momentOf = (asked: DateAsked, value: number): number | undefined => {
	if (!isDayField(asked.field)) {
		return value + asked.offset * MINUTE
	}
	const starts = dayStart(asked.timezone ?? "UTC", value)
	return starts === undefined ? undefined : starts + asked.offset * MINUTE
}

const Dated = Schema.Struct({ id: Schema.String, value: Schema.Int })

/**
 * The records whose moment came after `after` and by `by`, the earliest first. One put away is
 * never among them.
 */
export const comeBetween = (
	sql: Sql,
	asked: DateAsked,
	after: number,
	by: number,
): ReadonlyArray<Come> => {
	const offset = asked.offset * MINUTE
	// a day starts at most a day from its midnight in UTC, whatever the zone: read a little wide,
	// then keep those whose moment is inside
	const [low, high] = isDayField(asked.field)
		? [dayNumber(after - offset - DAY), dayNumber(by - offset + DAY)]
		: [after - offset, by - offset]
	return rows(
		sql,
		Dated,
		`SELECT id, "${asked.field}" AS value FROM ${TABLES[asked.on]}
		WHERE archived = 0 AND "${asked.field}" BETWEEN ? AND ?`,
		low,
		high,
	)
		.flatMap(({ id, value }) => {
			const moment = momentOf(asked, value)
			return moment === undefined || moment <= after || moment > by ? [] : [{ id, value, moment }]
		})
		.toSorted((a, b) => a.moment - b.moment || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** The first moment after `after` that any record's date comes to; null with none ahead. */
export const nextCome = (sql: Sql, asked: DateAsked, after: number): number | null => {
	const from = after - asked.offset * MINUTE
	// days are read from a day early, as above: the first three may come too soon, the next can't
	const found = rows(
		sql,
		Schema.Struct({ value: Schema.Int }),
		`SELECT DISTINCT "${asked.field}" AS value FROM ${TABLES[asked.on]}
		WHERE archived = 0 AND "${asked.field}" >= ? ORDER BY value LIMIT 4`,
		isDayField(asked.field) ? dayNumber(from - DAY) : from + 1,
	)
	return found.reduce<number | null>((soonest, { value }) => {
		const moment = momentOf(asked, value)
		return moment === undefined || moment <= after
			? soonest
			: soonest === null
				? moment
				: Math.min(soonest, moment)
	}, null)
}

/** The key a record's run is admitted by: its date moved, it is another; unmoved, the same for good. */
export const dateKey = (asked: DateAsked, come: Come): string =>
	`date:${come.id}:${asked.field}:${come.value}:${asked.offset}`
