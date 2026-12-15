import { Schema } from "effect"
import { writerOrTheirPerson } from "./Messages.ts"
import type { RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A project once took updates: a health, and some words. Nothing posts, lists or shows one any
// more. The rows stay as they were, and so does their record type, so that a line of history, a
// notice or a saved automation from then still reads, an undo of one still works, and purging the
// project erases them.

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

/** The project an old update was posted on; undefined once it is erased. */
export const projectOfUpdate = (sql: Sql, id: string): string | undefined =>
	rows(
		sql,
		Schema.Struct({ project: Schema.String }),
		"SELECT project FROM updates WHERE id = ?",
		id,
	)[0]?.project
