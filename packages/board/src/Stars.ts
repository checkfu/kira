import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** The records a person can star. */
export const StarType = Schema.Literals(["issue", "project"])
export type StarType = typeof StarType.Type

/** A starred record, as a sidebar lists it. */
export const Starred = Schema.Struct({
	type: StarType,
	id: Schema.String,
	title: Schema.String,
	/** An issue's number, for its key; null for a project. */
	number: Schema.NullOr(Schema.Int),
	status: Schema.String,
	archived: Schema.Boolean,
})
export type Starred = typeof Starred.Type

const TABLES = { issue: "issues", project: "projects" } as const
const StarredRow = Schema.Struct({ ...Starred.fields, archived: Flag })

/** The person a star is for: only people have stars. */
const personOf = (actor: Actor) => {
	personOnly("Star", actor)
	return actor.by
}

/**
 * Stars: a person's own marks on records. Personal state, so plain rows
 * outside history, never undone, and only people have them.
 */
export const makeStars = (sql: Sql) => {
	return {
		/** Stars a record for the person. Starring it again changes nothing. */
		star: (type: StarType, id: string, actor: Actor) => {
			const person = personOf(actor)
			if (!any(sql, `SELECT 1 FROM ${TABLES[type]} WHERE id = ?`, id)) {
				throw refusal("NotFound")
			}
			sql.run(
				"INSERT INTO stars (person, record_type, record, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
				person,
				type,
				id,
				actor.at,
			)
		},
		/** Takes the person's star off a record, if it had one. */
		unstar: (type: StarType, id: string, actor: Actor) => {
			sql.run(
				"DELETE FROM stars WHERE person = ? AND record_type = ? AND record = ?",
				personOf(actor),
				type,
				id,
			)
		},
		/** What this person starred, in the order they starred it; nobody else's. */
		of: (person: string): ReadonlyArray<Starred> =>
			rows(
				sql,
				StarredRow,
				`SELECT stars.record_type AS type, stars.record AS id,
					COALESCE(issues.title, projects.title) AS title, issues.number AS number,
					COALESCE(issues.status, projects.status) AS status,
					COALESCE(issues.archived, projects.archived) AS archived
				FROM stars
				LEFT JOIN issues ON stars.record_type = 'issue' AND issues.id = stars.record
				LEFT JOIN projects ON stars.record_type = 'project' AND projects.id = stars.record
				-- a star whose record isn't there (a restored backup can carry one) is left out
				WHERE stars.person = ? AND COALESCE(issues.id, projects.id) IS NOT NULL
				ORDER BY stars.at, stars.rowid`,
				person,
			).map((row) => ({ ...row, archived: row.archived === 1 })),
	}
}
