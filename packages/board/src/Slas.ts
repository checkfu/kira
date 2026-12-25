import { Option, Schema } from "effect"
import { EVENT_FIELDS, EventCondition, holdsAll } from "./Automations.ts"
import type { Happened } from "./Automations.ts"
import { STATUS_WORDS } from "./FieldWords.ts"
import { Status } from "./Issues.ts"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// How long an issue may take to reach a status, as rules: "issues that meet these conditions reach
// In Progress within 4 hours of being filed". The soonest moment any rule gives an issue is kept on
// its row, for its page to count down to, and is gone once the issue gets there. An issue that comes
// near its moment, or passes it, is told of to automations, once each; a rule does nothing else.
// The rules are kept in settings, one row each.

/** A status a rule may wait for. */
export const SlaTarget = Schema.Literals(["todo", "in_progress", "in_review", "done"])
export type SlaTarget = typeof SlaTarget.Type

/** The most rules there may be, and the most conditions one has. */
const SLAS_MOST = 20
export const SLA_CONDITIONS_MOST = 10
/** The longest one may give, in hours: a year. */
export const SLA_HOURS_MOST = 366 * 24

/** A rule as a person writes it. */
export const NewSla = Schema.Struct({
	id: Id,
	/** the project its issues are in; null for any, and none */
	project: Schema.NullOr(Id),
	conditions: Schema.Array(EventCondition).check(Schema.isMaxLength(SLA_CONDITIONS_MOST)),
	to: SlaTarget,
	hours: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: SLA_HOURS_MOST })),
})
export type NewSla = typeof NewSla.Type

export const Sla = Schema.Struct({
	...NewSla.fields,
	by: Schema.String,
	/** when it was first made: it is for issues filed since, so an old board is not late at once */
	from: Schema.Int,
})
export type Sla = typeof Sla.Type

/** How long a rule gives, in words: "4 hours", "2 days". */
const slaTime = (hours: number): string => {
	const [many, unit] = hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"]
	return `${many} ${unit}${many === 1 ? "" : "s"}`
}

/** What a rule asks of an issue, as an automation's run is told it: "In Progress within 4 hours". */
export const slaSays = ({ to, hours }: Pick<Sla, "to" | "hours">): string =>
	`${STATUS_WORDS[to]} within ${slaTime(hours)}`

/** How much of its time an issue has used when it is said to be nearly late. */
const NEARLY = 0.75
/** The most issues one pass tells of. */
const SLA_AT_ONCE = 200

const HOUR = 60 * 60_000
const ORDER: ReadonlyArray<Status> = ["backlog", "todo", "in_progress", "in_review", "done"]

/** Whether an issue in this status is where a rule wants it, or finished without getting there. */
export const reached = (status: Status, to: SlaTarget): boolean =>
	status === "canceled" || status === "duplicate" || ORDER.indexOf(status) >= ORDER.indexOf(to)

const KEPT = "sla:"
const readSla = Schema.decodeUnknownOption(Schema.fromJsonString(Sla))
const Row = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null]))
const Held = Schema.Struct({
	status: Status,
	archived: Schema.Int,
	project: Schema.NullOr(Schema.String),
	created_at: Schema.Int,
	sla_rule: Schema.NullOr(Schema.String),
	sla_by: Schema.NullOr(Schema.Int),
})

/** When an issue's next word is due, read off its row: nearly late, then late. */
const NEXT = `CASE WHEN sla_told IS NULL THEN created_at + CAST((sla_by - created_at) * ${NEARLY} AS INTEGER) ELSE sla_by END`
// `+archived` so the few with a time are read by it, not every issue that is not archived
const WAITS = "sla_by IS NOT NULL AND +archived = 0 AND COALESCE(sla_told, '') != 'breached'"
/** The issues below one, however far: a change to it may change them, with no line of their own. */
const BELOW = `WITH RECURSIVE down (id) AS (
	SELECT id FROM issues WHERE parent = ?
	UNION ALL SELECT issues.id FROM issues JOIN down ON issues.parent = down.id
) SELECT id FROM down`

export const makeSlas = (
	sql: Sql,
	records: Pick<Records, "once" | "beat">,
	board: {
		/** whether every automation is paused: nobody would hear, so nothing is told until they go on */
		readonly paused: () => boolean
		readonly happened: (it: Happened) => void
	},
) => {
	/** Every rule, oldest first. One this build can't read is left out. */
	const kept = (): ReadonlyArray<Sla> =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			`SELECT value FROM settings WHERE name LIKE '${KEPT}%'`,
		)
			.flatMap(({ value }) => Option.toArray(readSla(value)))
			.toSorted((a, b) => a.from - b.from || a.id.localeCompare(b.id))
	/** Puts an issue's moment right, by the rules as they are and the issue as it is. */
	const settle = (id: string, rules: ReadonlyArray<Sla>): void => {
		const [row] = rows(sql, Row, "SELECT * FROM issues WHERE id = ?", id)
		const [issue] = rows(
			sql,
			Held,
			"SELECT status, archived, project, created_at, sla_rule, sla_by FROM issues WHERE id = ?",
			id,
		)
		if (row === undefined || issue === undefined) {
			return
		}
		const soonest = rules
			.flatMap((rule) =>
				issue.archived === 0 &&
				issue.created_at >= rule.from &&
				(rule.project === null || rule.project === issue.project) &&
				!reached(issue.status, rule.to) &&
				holdsAll({ conditions: rule.conditions }, row)
					? [{ rule: rule.id, by: issue.created_at + rule.hours * HOUR }]
					: [],
			)
			.reduce<{ readonly rule: string; readonly by: number } | null>(
				(best, each) => (best === null || each.by < best.by ? each : best),
				null,
			)
		if ((soonest?.by ?? null) !== issue.sla_by || (soonest?.rule ?? null) !== issue.sla_rule) {
			// another moment is told of anew
			sql.run(
				"UPDATE issues SET sla_rule = ?, sla_by = ?, sla_told = NULL WHERE id = ?",
				soonest?.rule ?? null,
				soonest?.by ?? null,
				id,
			)
		}
	}
	/** After the rules change: every issue one of them may be for, or was. */
	const settleAll = (rules: ReadonlyArray<Sla>): void => {
		const [first] = rules
		for (const { id } of rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`SELECT id FROM issues WHERE sla_by IS NOT NULL${
				first === undefined ? "" : " OR (archived = 0 AND created_at >= ?)"
			}`,
			...(first === undefined ? [] : [first.from]),
		)) {
			settle(id, rules)
		}
	}
	return {
		shown: kept,
		/** Makes a rule, or writes one over by its id, by a person. */
		keep: (sla: NewSla, actor: Actor, key: string): ReadonlyArray<Sla> => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				const before = kept()
				const old = before.find((each) => each.id === sla.id)
				if (old === undefined && before.length >= SLAS_MOST) {
					throw refusal("BadInput", `There may be ${SLAS_MOST} of these at most.`)
				}
				if (
					sla.project !== null &&
					!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", sla.project)
				) {
					throw refusal("NotFound")
				}
				const unknown = sla.conditions.find(
					({ field }) => field !== "labels" && EVENT_FIELDS.get("issue")?.has(field) !== true,
				)
				if (unknown !== undefined) {
					throw refusal("BadInput", `An issue has no ${unknown.field} to compare.`)
				}
				const row: Sla = { ...sla, by: actor.by, from: old?.from ?? actor.at }
				sql.run(
					"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
					`${KEPT}${sla.id}`,
					JSON.stringify(row),
				)
				settleAll(kept())
				records.beat()
				return sla.id
			})
			return kept()
		},
		/** Takes a rule away: its issues count down to nothing, or to another rule's moment. */
		drop: (id: string, actor: Actor, key: string): ReadonlyArray<Sla> => {
			records.once(key, () => {
				personOnly("SetBuiltInRule", actor)
				sql.run("DELETE FROM settings WHERE name = ?", `${KEPT}${id}`)
				settleAll(kept())
				records.beat()
				return id
			})
			return kept()
		},
		/** An issue was filed or changed: its moment is put right, and those below it where they may have moved with it. */
		changed: (id: string, field: string): void => {
			const rules = kept()
			if (rules.length === 0) {
				return
			}
			settle(id, rules)
			if (field === "project" || field === "parent" || field === "archived") {
				for (const below of rows(sql, Schema.Struct({ id: Schema.String }), BELOW, id)) {
					settle(below.id, rules)
				}
			}
		},
		/** When an issue is next to be told of; null with none, or while automations are paused. */
		nextDue: (): number | null =>
			board.paused()
				? null
				: (rows(
						sql,
						Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
						`SELECT MIN(${NEXT}) AS at FROM issues WHERE ${WAITS}`,
					)[0]?.at ?? null),
		/** Tells of each issue that came near its moment or passed it, once each. */
		tend: (now: number): void => {
			if (board.paused()) {
				return
			}
			const rules = kept()
			const says = new Map(rules.map((each) => [each.id, slaSays(each)]))
			for (const { id, by, rule } of rows(
				sql,
				Schema.Struct({ id: Schema.String, by: Schema.Int, rule: Schema.NullOr(Schema.String) }),
				`SELECT id, sla_by AS by, sla_rule AS rule FROM issues WHERE ${WAITS} AND ${NEXT} <= ? ORDER BY sla_by, id LIMIT ?`,
				now,
				SLA_AT_ONCE,
			)) {
				const late = by <= now
				sql.atomically(() => {
					// said only of what is so now: a moment that moved is told of when it comes
					settle(id, rules)
					if (
						!any(
							sql,
							"SELECT 1 FROM issues WHERE id = ? AND sla_by = ? AND sla_rule = ?",
							id,
							by,
							rule,
						)
					) {
						return
					}
					sql.run("UPDATE issues SET sla_told = ? WHERE id = ?", late ? "breached" : "soon", id)
					board.happened({
						on: "issue",
						record: id,
						event: late ? "sla_breached" : "sla_soon",
						key: String(by),
						// which rule, by its id and in words
						about: { sla_rule: rule, sla: says.get(rule ?? "") ?? "" },
						actor: { by: "slas", kind: "system", for: null, door: "system", at: now },
					})
				})
			}
		},
	}
}
