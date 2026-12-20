import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

const ProjectState = Schema.Struct({ title: Schema.String, archived: Flag })

/**
 * Refuses a write into a project that is not here, or that is archived: that one by its name, the
 * same words for every kind of record put in it (KIR-1367).
 */
export const openProject = (sql: Sql, id: string, missing: string, back = false): void => {
	const [project] = rows(sql, ProjectState, "SELECT title, archived FROM projects WHERE id = ?", id)
	if (project === undefined) {
		throw refusal("NotFound", missing)
	}
	// an undo puts back the project a record was in, archived since or not
	if (project.archived === 1 && !back) {
		throw refusal("Archived", `${project.title} is archived: restore it first (ProjectRestore).`)
	}
}
