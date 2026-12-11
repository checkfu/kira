import { Schema } from "effect"
import type { RecordType, Records, Row } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Email, Id } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { MessageBody } from "./Messages.ts"

/** How a project is going, as an update says. */
export const Health = Schema.Literals(["on_track", "at_risk", "off_track"])
export type Health = typeof Health.Type

export const UpdateField = Schema.Literals(["archived"])
export type UpdateField = typeof UpdateField.Type

/**
 * A report on a project: its health and what to say. Never edited: a
 * correction is a new update. It is archived, restored or purged, and
 * nothing else.
 */
export const Update = Schema.Struct({
	id: Id,
	project: Id,
	/** The person it is from. */
	author: Email,
	/** Who wrote it: the author, or the agent acting for them. */
	by: Schema.String,
	health: Health,
	description: MessageBody,
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Update = typeof Update.Type

export const NewUpdate = Schema.Struct({
	id: Id,
	project: Id,
	health: Health,
	description: MessageBody,
})
export type NewUpdate = typeof NewUpdate.Type

const UpdateRow = Schema.Struct({ ...Update.fields, archived: Flag })
const COLUMNS =
	"id, project, author, by, health, description, archived, created_at AS createdAt, updated_at AS updatedAt"

/** A project's health is its latest live update's: never stored, so never out of step. */
export const HEALTH_OF_PROJECT = `(SELECT health FROM updates
	WHERE updates.project = projects.id AND updates.archived = 0
	ORDER BY updates.created_at DESC, updates.id DESC LIMIT 1)`

/** Only who wrote an update archives or restores it. */
const writtenBy = (record: Row, actor: Actor) => {
	if (record["by"] !== actor.by) {
		throw refusal("NotYours", "Only who wrote an update can archive it.")
	}
}

export const updateType = (sql: Sql): RecordType => ({
	name: "update",
	table: "updates",
	// an update never changes: only whether it is archived
	fields: {},
	mayChange: writtenBy,
	// updates on an archived project are as frozen as the project, as its thread is
	checkChange: (update) => {
		if (
			any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 1", String(update["project"]))
		) {
			throw refusal("Archived", "The project is archived. Restore it to change its updates.")
		}
	},
	belongingTo: (typeName, id) =>
		typeName === "project"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM updates WHERE project = ?",
					id,
				).map((row) => row.id)
			: [],
})

export const makeUpdates = (sql: Sql, records: Records) => {
	const read = (id: string): Update | undefined => {
		const [row] = rows(sql, UpdateRow, `SELECT ${COLUMNS} FROM updates WHERE id = ?`, id)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string): Update => {
		const update = read(id)
		if (update === undefined) {
			throw refusal("NotFound")
		}
		return update
	}
	return {
		get: read,

		/** Posts an update on a project: its health, and what to say. */
		post: (update: NewUpdate, actor: Actor, key: string): Update =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewUpdate)(update)) {
						throw refusal("BadInput", "An update needs a health and some words.")
					}
					if (read(update.id) !== undefined) {
						throw refusal("IdTaken")
					}
					if (!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", update.project)) {
						throw refusal("NotFound", "There is no project like that to post an update on.")
					}
					sql.run(
						`INSERT INTO updates (id, project, author, by, health, description, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						update.id,
						update.project,
						actor.for ?? actor.by,
						actor.by,
						update.health,
						update.description,
						actor.at,
						actor.at,
					)
					records.created(
						"update",
						update.id,
						{ project: update.project, health: update.health, description: update.description },
						actor,
						key,
					)
					return update.id
				}),
			),

		/** Archives or restores an update: the one change it takes. */
		edit: (
			id: string,
			field: UpdateField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Update =>
			existing(
				records.once(key, () => {
					records.edit("update", id, field, was, to, actor, key)
					return id
				}),
			),

		/** A project's updates, newest first; archived ones left out. */
		of: (project: string): ReadonlyArray<Update> =>
			rows(
				sql,
				UpdateRow,
				`SELECT ${COLUMNS} FROM updates WHERE project = ? AND archived = 0
				ORDER BY created_at DESC, id DESC`,
				project,
			).map((row) => ({ ...row, archived: false })),
	}
}
