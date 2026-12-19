import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

const ProjectState = Schema.Struct({ title: Schema.String, archived: Flag })

/** Refuses a write into a project that is not here, or that is archived: that one by its name. */
export const openProject = (sql: Sql, id: string, missing: string): void => {
	const [project] = rows(sql, ProjectState, "SELECT title, archived FROM projects WHERE id = ?", id)
	if (project === undefined) {
		throw refusal("NotFound", missing)
	}
	if (project.archived === 1) {
		throw refusal("Archived", `${project.title} is archived: restore it first (ProjectRestore).`)
	}
}
