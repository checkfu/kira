import { Schema } from "effect"
import { AgentId } from "./Agents.ts"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Change } from "./Values.ts"
import type { Actor } from "./Values.ts"

const DAY = 86_400_000

/** A day, as "2026-12-11", in UTC. */
export const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))

/** The day a moment falls on, in UTC. */
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

/** When a day starts, or nothing if it isn't a day. */
const startOf = (day: string): number => {
	const start = Date.parse(`${day}T00:00:00.000Z`)
	if (!Schema.is(Day)(day) || Number.isNaN(start)) {
		throw refusal("BadInput", "A day reads like 2026-12-11.")
	}
	return start
}

/**
 * The task or project a change is on, as a person finds it: a message's,
 * an update's or a link's is the record it sits on. Null once it's erased.
 */
export const Home = Schema.Struct({
	type: Schema.Literals(["task", "project"]),
	id: Schema.String,
	/** the task's number, as in KIR-12; null for a project */
	number: Schema.NullOr(Schema.Int),
	title: Schema.String,
})
export type Home = typeof Home.Type

/** A line of a session, with the task or project it is on. */
export const SessionLine = Schema.Struct({ ...Change.fields, home: Schema.NullOr(Home) })
export type SessionLine = typeof SessionLine.Type

const Where = Schema.Struct({ type: Schema.String, id: Schema.String })

/**
 * An agent's session: everything one connected agent changed in one day
 * (UTC). Nothing is stored for it. A session is its lines of history, so a
 * call after midnight is in a new one and an ended one can take nothing more.
 */
export const Session = Schema.Struct({
	agent: AgentId,
	/** What the agent's app is called ("Claude"), whoever connected it. */
	client: Schema.NullOr(Schema.String),
	day: Day,
	/** The person the agent acted for. */
	for: Schema.NullOr(Schema.String),
	/** How many changes it made, its own undos among them. */
	changes: Schema.Int,
	/** How many of them still stand: not put back, and not themselves an undo. */
	standing: Schema.Int,
	first: Schema.Int,
	last: Schema.Int,
})
export type Session = typeof Session.Type

const SessionRow = Schema.Struct({ ...Session.fields, day: Schema.Int })

export const makeSessions = (sql: Sql, records: Records) => ({
	/** Agents' sessions, the latest first. */
	list: (take: number): ReadonlyArray<Session> =>
		rows(
			sql,
			SessionRow,
			`SELECT c.by AS agent, (SELECT client FROM agents WHERE agents.id = c.by) AS client, c.at / ${DAY} AS day, MAX(c.on_behalf) AS "for", COUNT(*) AS changes,
				SUM(c.undoes IS NULL AND c.field != 'purged'
					AND NOT EXISTS (SELECT 1 FROM changes AS u WHERE u.undoes = c.seq)) AS standing,
				MIN(c.at) AS first, MAX(c.at) AS last
			FROM changes AS c WHERE c.kind = 'agent'
			GROUP BY c.by, c.at / ${DAY} ORDER BY day DESC, last DESC LIMIT ?`,
			take,
		).map((row) => ({ ...row, day: dayOf(row.day * DAY) })),

	/**
	 * How many tasks and projects an agent made or archived in a day: what
	 * the board counts before it holds the next one for a person's yes.
	 */
	madeOrArchived: (agent: string, day: string): number => {
		const start = startOf(day)
		return (
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				`SELECT COUNT(*) AS count FROM changes
				WHERE by = ? AND at >= ? AND at < ? AND type IN ('task', 'project')
					AND (field = 'created' OR (field = 'archived' AND now = 'true'))`,
				agent,
				start,
				start + DAY,
			)[0]?.count ?? 0
		)
	},

	/** What a session changed, in the order it did, each line with the task or project it is on. */
	changes: (agent: string, day: string): ReadonlyArray<SessionLine> => {
		const start = startOf(day)
		const homes = new Map<string, Home | null>()
		const homeOf = (type: string, id: string): Home | null => {
			const known = homes.get(`${type}:${id}`)
			if (known !== undefined) {
				return known
			}
			const found = findHome(type, id)
			homes.set(`${type}:${id}`, found)
			return found
		}
		const findHome = (type: string, id: string): Home | null => {
			switch (type) {
				case "task":
					return (
						rows(
							sql,
							Home,
							`SELECT 'task' AS type, id, number, title FROM tasks WHERE id = ?`,
							id,
						)[0] ?? null
					)
				case "project":
					return (
						rows(
							sql,
							Home,
							`SELECT 'project' AS type, id, NULL AS number, title FROM projects WHERE id = ?`,
							id,
						)[0] ?? null
					)
				case "message":
				case "update":
				case "link": {
					const [where] = rows(
						sql,
						Where,
						type === "message"
							? `SELECT home_type AS type, home AS id FROM messages WHERE id = ?`
							: type === "update"
								? `SELECT 'project' AS type, project AS id FROM updates WHERE id = ?`
								: `SELECT source_type AS type, source AS id FROM links WHERE id = ?`,
						id,
					)
					return where === undefined ? null : homeOf(where.type, where.id)
				}
				default:
					return null
			}
		}
		return records
			.madeBy(agent, start, start + DAY)
			.map((line) => ({ ...line, home: homeOf(line.type, line.record) }))
	},

	/**
	 * Puts back everything a session changed that still stands, the newest
	 * first. Each change is put back on its own: one that can't be (the field
	 * has moved on since) is left and counted. Only a person may.
	 */
	undo: (agent: string, day: string, actor: Actor, key: string) => {
		personOnly("UndoSession", actor)
		const start = startOf(day)
		let undone = 0
		let left = 0
		for (const line of records.standingBy(agent, start, start + DAY)) {
			try {
				records.undo(line.seq, actor, `${key}:${line.seq}`)
				undone += 1
			} catch (error) {
				if (!isRefused(error)) {
					throw error
				}
				left += 1
			}
		}
		return { undone, left }
	},
})
