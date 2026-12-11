import { Schema } from "effect"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { MessageBody, writerOrTheirPerson } from "./Messages.ts"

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
	/** Who it is from: a member's address, or the id of a contact an import brought in. */
	author: Schema.String,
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

/** An update as an import brings it: with who wrote it there, and when. */
export const ImportedUpdate = Schema.Struct({
	...NewUpdate.fields,
	/** A member's address, or a contact's id (see Contacts). */
	author: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(320)),
	postedAt: Schema.Int,
})
export type ImportedUpdate = typeof ImportedUpdate.Type

const UpdateRow = Schema.Struct({ ...Update.fields, archived: Flag })
const COLUMNS =
	"id, project, author, by, health, description, archived, created_at AS createdAt, updated_at AS updatedAt"

/** A project's health is its latest live update's: never stored, so never out of step. */
export const HEALTH_OF_PROJECT = `(SELECT health FROM updates
	WHERE updates.project = projects.id AND updates.archived = 0
	ORDER BY updates.created_at DESC, updates.id DESC LIMIT 1)`

export const updateType = (sql: Sql): RecordType => ({
	name: "update",
	table: "updates",
	// an update never changes: only whether it is archived
	fields: {},
	mayChange: (record, actor) => writerOrTheirPerson(record, actor, "an update"),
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

		/**
		 * Brings in an update from elsewhere, as its author wrote it and when.
		 * Its id comes from the source, so a second run adds nothing. The
		 * author is a member or a contact. The caller makes the actor the
		 * import's, so nobody is told. An archived project takes it too: what
		 * is brought over is its past.
		 */
		import: (update: ImportedUpdate, actor: Actor, key: string) => {
			if (!Schema.is(ImportedUpdate)(update)) {
				throw refusal(
					"BadInput",
					"An imported update needs a health, its words, its author and its time.",
				)
			}
			if (read(update.id) !== undefined) {
				return { update: existing(update.id), added: false }
			}
			return sql.atomically(() => {
				if (!any(sql, "SELECT 1 FROM projects WHERE id = ?", update.project)) {
					throw refusal("NotFound", "There is no project like that to import an update into.")
				}
				if (
					!any(
						sql,
						"SELECT 1 FROM people WHERE email = ?1 UNION ALL SELECT 1 FROM contacts WHERE id = ?1",
						update.author,
					)
				) {
					throw refusal(
						"NotFound",
						"Its author is neither a member nor a contact. Mirror the contact first.",
					)
				}
				sql.run(
					`INSERT INTO updates (id, project, author, by, health, description, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
					update.id,
					update.project,
					update.author,
					update.author,
					update.health,
					update.description,
					update.postedAt,
					update.postedAt,
				)
				records.created(
					"update",
					update.id,
					{ project: update.project, health: update.health, description: update.description },
					{ ...actor, at: update.postedAt },
					key,
				)
				return { update: existing(update.id), added: true }
			})
		},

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
