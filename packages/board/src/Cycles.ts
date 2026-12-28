import { Schema } from "effect"
import { ADDED_WITH, stands } from "./Records.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Day, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Cycles: the periods a workspace plans its issues into, one after another, each with a name, a first
// day and a last. No two share a day, so a day is in one cycle at most. A cycle is a record like any
// other: made, renamed, moved and archived with a line of history, and undone like any. Archiving one
// is how it is deleted: its issues keep their column, and an archived cycle reads as none.
//
// Its days are one value, kept as "20270104-20270117": a cycle moves in one change and one undo.

export const CYCLE_NAME_MOST = 80
/** The longest a cycle may be, in days: a year. */
const CYCLE_DAYS_MOST = 366
/** The most issues one close moves. */
const MOVED_AT_ONCE = 1000

export const CycleName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(CYCLE_NAME_MOST),
)

const Days = Schema.String.check(Schema.isPattern(/^\d{8}-\d{8}$/u))
/** A cycle's first and last day as its record keeps them. */
export const daysText = (start: Day, end: Day): string => `${start}-${end}`

export const Cycle = Schema.Struct({
	id: Id,
	name: CycleName,
	/** its first day */
	start: Day,
	/** its last day, which is in it */
	end: Day,
	/** its end was looked at, and where its unfinished issues go was said */
	closed: Schema.Boolean,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
})
export type Cycle = typeof Cycle.Type

export const NewCycle = Schema.Struct({ id: Id, name: CycleName, start: Day, end: Day })
export type NewCycle = typeof NewCycle.Type

/** What of a cycle changes: its days together, as `daysText` writes them. */
export const CycleField = Schema.Literals(["name", "days", "closed", "archived"])
export type CycleField = typeof CycleField.Type

/** A cycle with how far along it is: its issues that are not archived, and their points. */
export const CycleListed = Schema.Struct({
	...Cycle.fields,
	issues: Schema.Int,
	done: Schema.Int,
	/** those neither done, canceled nor a duplicate: what closing it asks about */
	unfinished: Schema.Int,
	points: Schema.Int,
	pointsDone: Schema.Int,
})
export type CycleListed = typeof CycleListed.Type

/** An issue put in a cycle after its first day, and its points. */
export const CycleLater = Schema.Struct({
	issue: Id,
	at: Schema.Int,
	estimate: Schema.NullOr(Schema.Int),
})

/** Where a cycle stands on a day, for its reader: one with an end nobody has closed asks to be. */
type CycleStands = "coming" | "going" | "over" | "closed"
export const cycleStands = (
	cycle: Pick<Cycle, "start" | "end" | "closed">,
	today: Day,
): CycleStands =>
	cycle.closed ? "closed" : today < cycle.start ? "coming" : today <= cycle.end ? "going" : "over"

/** Where a cycle's unfinished issues go when it is closed: to another, out of any, or nowhere. */
export const CycleMove = Schema.Union([
	Schema.TaggedStruct("To", { cycle: Id }),
	Schema.TaggedStruct("Out", {}),
	Schema.TaggedStruct("Stay", {}),
])
export type CycleMove = typeof CycleMove.Type

/** Days as the board's column keeps them, read back in a statement. */
const START = "CAST(substr(cycles.days, 1, 8) AS INTEGER)"
const END = "CAST(substr(cycles.days, 10) AS INTEGER)"

const flag = Schema.Literals([0, 1])
const Row = Schema.Struct({
	id: Id,
	name: Schema.String,
	start: Schema.Int,
	end: Schema.Int,
	closed: flag,
	archived: flag,
	createdAt: Schema.Int,
})
const COLUMNS = `cycles.id, cycles.name, ${START} AS start, ${END} AS "end", cycles.closed, cycles.archived,
	cycles.created_at AS createdAt`
const shaped = (row: typeof Row.Type): Cycle => ({
	...row,
	closed: row.closed === 1,
	archived: row.archived === 1,
})

const UNFINISHED = "issues.status NOT IN ('done', 'canceled', 'duplicate')"
const ListedRow = Schema.Struct({
	...Row.fields,
	issues: Schema.Int,
	done: Schema.Int,
	unfinished: Schema.Int,
	points: Schema.Int,
	pointsDone: Schema.Int,
})
const LISTED = `SELECT ${COLUMNS}, COUNT(issues.id) AS issues,
	COALESCE(SUM(issues.status = 'done'), 0) AS done,
	COALESCE(SUM(${UNFINISHED}), 0) AS unfinished,
	COALESCE(SUM(issues.estimate), 0) AS points,
	COALESCE(SUM(CASE WHEN issues.status = 'done' THEN issues.estimate END), 0) AS pointsDone
FROM cycles LEFT JOIN issues ON issues.cycle = cycles.id AND issues.archived = 0
WHERE cycles.archived = 0 GROUP BY cycles.id ORDER BY ${START}, cycles.id`

const DAY = 24 * 60 * 60_000
const momentOf = (day: Day): number =>
	Date.UTC(Math.floor(day / 10_000), (Math.floor(day / 100) % 100) - 1, day % 100)

/** Whether a day is one the calendar has. */
const isDay = (day: number): boolean => {
	const year = Math.floor(day / 10_000)
	const month = Math.floor(day / 100) % 100
	const inMonth = (Date.UTC(year, month, 1) - Date.UTC(year, month - 1, 1)) / DAY
	return month >= 1 && month <= 12 && day % 100 >= 1 && day % 100 <= inMonth
}

const nameIsFree = (sql: Sql, name: string, except: string) => {
	if (
		any(
			sql,
			"SELECT 1 FROM cycles WHERE lower(name) = lower(?) AND archived = 0 AND id <> ?",
			name,
			except,
		)
	) {
		throw refusal("NameTaken", `There's already a cycle named ${name}.`)
	}
}

/** Refuses days that are not a period, or that share one with another cycle. */
const daysAreFree = (sql: Sql, days: string, except: string) => {
	const start = Number(days.slice(0, 8))
	const end = Number(days.slice(9))
	if (!isDay(start) || !isDay(end) || end < start) {
		throw refusal("BadInput", "A cycle's last day is its first day or one after it.")
	}
	if ((momentOf(end) - momentOf(start)) / DAY >= CYCLE_DAYS_MOST) {
		throw refusal("BadInput", "A cycle is a year long at most.")
	}
	const [other] = rows(
		sql,
		Schema.Struct({ name: Schema.String }),
		`SELECT name FROM cycles WHERE archived = 0 AND id <> ? AND ${START} <= ? AND ${END} >= ? LIMIT 1`,
		except,
		end,
		start,
	)
	if (other !== undefined) {
		throw refusal(
			"NotAllowedHere",
			`It shares a day with ${other.name}. Two cycles can't have the same day.`,
		)
	}
}

export const cycleType = (sql: Sql): RecordType => ({
	name: "cycle",
	table: "cycles",
	fields: { name: CycleName, days: Days, closed: Schema.Boolean },
	checkChange: (cycle, field, to) => {
		const id = String(cycle["id"])
		if (field === "name" && cycle["archived"] === 0) {
			nameIsFree(sql, String(to), id)
		}
		if (field === "days" && cycle["archived"] === 0) {
			daysAreFree(sql, String(to), id)
		}
		if (field === "archived" && to === false) {
			nameIsFree(sql, String(cycle["name"]), id)
			daysAreFree(sql, String(cycle["days"]), id)
		}
	},
})

export const makeCycles = (sql: Sql, records: Records) => {
	const read = (id: string): Cycle | undefined => {
		const [row] = rows(sql, Row, `SELECT ${COLUMNS} FROM cycles WHERE id = ?`, id)
		return row === undefined ? undefined : shaped(row)
	}
	const existing = (id: string): Cycle => {
		const cycle = read(id)
		if (cycle === undefined) {
			throw refusal("NotFound", "There's no cycle like that.")
		}
		return cycle
	}
	const live = (id: string): Cycle => {
		const cycle = existing(id)
		if (cycle.archived) {
			throw refusal("NotFound", "That cycle was deleted.")
		}
		return cycle
	}
	return {
		get: read,

		/** The live cycles, the earliest first, each with how far along it is. */
		list: (): ReadonlyArray<CycleListed> =>
			rows(sql, ListedRow, LISTED).map((row) => ({ ...row, ...shaped(row) })),

		/** The live cycle with this name, whatever its case. */
		named: (name: string): Cycle | undefined => {
			const [row] = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM cycles WHERE lower(name) = lower(?) AND archived = 0`,
				name.trim(),
			)
			return row === undefined ? undefined : shaped(row)
		},

		/**
		 * Its issues added after the first day, newest first. An undo or redo restores an assignment
		 * with its original date, so count only assignments that still stand.
		 * `offset` is the reader's minutes from UTC: the day ends when theirs does.
		 */
		added: (id: string, offset: number): ReadonlyArray<typeof CycleLater.Type> =>
			rows(
				sql,
				CycleLater,
				`SELECT issues.id AS issue, MAX(line.at) AS at, issues.estimate FROM issues
				CROSS JOIN changes AS line ON line.type = 'issue' AND line.record = issues.id
					AND line.field = 'cycle' AND line.now = ?
				WHERE issues.cycle = ? AND issues.archived = 0
					AND line.at >= ? AND line.undoes IS NULL AND ${stands("line")}
				GROUP BY issues.id ORDER BY 2 DESC, 1`,
				JSON.stringify(id),
				id,
				momentOf(live(id).start) + DAY - offset * 60_000,
			),

		create: (cycle: NewCycle, actor: Actor, key: string): Cycle =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewCycle)(cycle)) {
						throw refusal(
							"BadInput",
							`A cycle needs a name of ${CYCLE_NAME_MOST} characters at most, a first day and a last.`,
						)
					}
					if (read(cycle.id) !== undefined) {
						throw refusal("IdTaken")
					}
					const days = daysText(cycle.start, cycle.end)
					nameIsFree(sql, cycle.name, cycle.id)
					daysAreFree(sql, days, cycle.id)
					sql.run(
						"INSERT INTO cycles (id, name, days, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
						cycle.id,
						cycle.name,
						days,
						actor.at,
						actor.at,
					)
					records.created("cycle", cycle.id, { name: cycle.name, days }, actor, key)
					return cycle.id
				}),
			),

		/** Renames a cycle, moves its days, opens it again, or archives it (deletes it) or brings it back. */
		edit: (
			id: string,
			field: CycleField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Cycle =>
			existing(
				records.once(key, () => {
					existing(id)
					records.edit("cycle", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Closes a cycle, its unfinished issues going where the person says: each is a change of its
		 * own, all of them and the close one write.
		 */
		close: (
			id: string,
			move: CycleMove,
			putIn: (issue: string, was: string, to: string | null, key: string) => void,
			actor: Actor,
			key: string,
		): Cycle =>
			existing(
				records.once(key, () =>
					sql.atomically(() => {
						if (live(id).closed) {
							throw refusal("NotAllowedHere", "It is closed already.")
						}
						if (move._tag === "To" && (live(move.cycle).closed || move.cycle === id)) {
							throw refusal("NotAllowedHere", "Pick another cycle that isn't closed.")
						}
						if (move._tag !== "Stay") {
							const unfinished = rows(
								sql,
								Schema.Struct({ id: Schema.String }),
								`SELECT id FROM issues WHERE cycle = ? AND archived = 0 AND ${UNFINISHED} ORDER BY number LIMIT ?`,
								id,
								MOVED_AT_ONCE + 1,
							)
							if (unfinished.length > MOVED_AT_ONCE) {
								throw refusal(
									"TooMany",
									`Closing a cycle moves ${MOVED_AT_ONCE} issues at most. Move some first.`,
								)
							}
							// one press, so one undo: each line is under the press's key
							unfinished.forEach((issue, at) =>
								putIn(
									issue.id,
									id,
									move._tag === "To" ? move.cycle : null,
									`${key}${ADDED_WITH}${at + 1}`,
								),
							)
						}
						records.edit("cycle", id, "closed", false, true, actor, key)
						return id
					}),
				),
			),
	}
}
