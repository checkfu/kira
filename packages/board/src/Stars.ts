import { Schema, SchemaTransformation } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** The records a person can star. */
export const StarType = Schema.Literals(["issue", "project", "doc"])
export type StarType = typeof StarType.Type

/** A starred record, as a sidebar lists it. */
export const Starred = Schema.Struct({
	type: StarType,
	id: Schema.String,
	title: Schema.String,
	/** An issue's number, for its key; null for a project or a doc. */
	number: Schema.NullOr(Schema.Int),
	/** The record's status; empty for a doc, which has none. */
	status: Schema.String,
	/** Archived, or for a doc put away with one above it. */
	archived: Schema.Boolean,
})
export type Starred = typeof Starred.Type

const isStarred = Schema.is(Starred)

/**
 * A person's stars as an answer carries them. A star this side can't read, such as one of a type a
 * newer board added, is left out and the rest are drawn, so a page from before a deploy keeps its
 * sidebar. What is sent is the list as it is.
 */
export const StarredList = Schema.Array(Schema.Unknown).pipe(
	Schema.decodeTo(
		Schema.Array(Starred),
		SchemaTransformation.transform({
			decode: (rows: ReadonlyArray<unknown>): ReadonlyArray<Starred> => rows.filter(isStarred),
			encode: (stars: ReadonlyArray<Starred>): ReadonlyArray<unknown> => stars,
		}),
	),
)

/** Where a starred record is: a doc star is only for a doc, not a design or a whiteboard. */
const FOUND = {
	issue: "SELECT 1 FROM issues WHERE id = ?",
	project: "SELECT 1 FROM projects WHERE id = ?",
	doc: "SELECT 1 FROM docs WHERE id = ? AND kind = 'doc'",
} as const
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
			if (!any(sql, FOUND[type], id)) {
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
				// a doc is put away when it or a doc above it is archived
				`WITH RECURSIVE gone(id) AS (
					SELECT id FROM docs WHERE archived = 1
					UNION SELECT d.id FROM docs AS d JOIN gone ON d.home = 'doc:' || gone.id
				)
				SELECT stars.record_type AS type, stars.record AS id,
					COALESCE(issues.title, projects.title, docs.title) AS title, issues.number AS number,
					COALESCE(issues.status, projects.status, '') AS status,
					COALESCE(issues.archived, projects.archived, docs.id IN (SELECT id FROM gone)) AS archived
				FROM stars
				LEFT JOIN issues ON stars.record_type = 'issue' AND issues.id = stars.record
				LEFT JOIN projects ON stars.record_type = 'project' AND projects.id = stars.record
				LEFT JOIN docs ON stars.record_type = 'doc' AND docs.id = stars.record
				-- a star whose record isn't there (a restored backup can carry one, a purged doc leaves
				-- one) is left out
				WHERE stars.person = ? AND COALESCE(issues.id, projects.id, docs.id) IS NOT NULL
				ORDER BY stars.at, stars.rowid`,
				person,
			).map((row) => ({ ...row, archived: row.archived === 1 })),
	}
}
