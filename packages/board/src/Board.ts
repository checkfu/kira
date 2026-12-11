import { Schema } from "effect"
import { backup, restore } from "./Backup.ts"
import type { Backup } from "./Backup.ts"
import { makeProjects, projectType } from "./Projects.ts"
import { makeRecords } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, migrate, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { MIGRATIONS } from "./Tables.ts"
import { makeTasks, taskType } from "./Tasks.ts"

export const FIRST_PREFIX = "KIR"

/**
 * A workspace: everything it holds, in one SQLite database.
 *
 * On Cloudflare the database is a Durable Object's own: one object for the
 * workspace, one writer at a time, real transactions. A command reads the
 * row, checks it, changes it and writes one line of history, together. What
 * a list reads is what a command wrote: there is no second copy to keep in
 * step.
 */
export const makeBoard = (sql: Sql) => {
	migrate(sql, MIGRATIONS)
	const records = makeRecords(sql, [taskType(sql), projectType(sql)])
	const setting = (name: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM settings WHERE name = ?",
			name,
		)[0]?.value

	return {
		tasks: makeTasks(sql, records),
		projects: makeProjects(sql, records),

		people: {
			/** Adds a person, or renames one already here. */
			join: (email: string, name: string, at: number) =>
				sql.run(
					"INSERT INTO people (email, name, joined_at) VALUES (?, ?, ?) ON CONFLICT (email) DO UPDATE SET name = excluded.name",
					email,
					name,
					at,
				),
			has: (email: string): boolean => any(sql, "SELECT 1 FROM people WHERE email = ?", email),
			list: () =>
				rows(
					sql,
					Schema.Struct({ email: Schema.String, name: Schema.String }),
					"SELECT email, name FROM people ORDER BY name",
				),
		},

		settings: {
			/** The letters before a task's number: KIR-12. */
			prefix: (): string => setting("prefix") ?? FIRST_PREFIX,
			setPrefix: (prefix: string) => {
				if (!/^[A-Z]{1,5}$/u.test(prefix)) {
					throw refusal("BadInput")
				}
				sql.run(
					"INSERT INTO settings (name, value) VALUES ('prefix', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
					prefix,
				)
			},
		},

		backup: () => backup(sql),
		restore: (from: Backup) => restore(sql, from),

		/** The record a command with this key touched, if one ran. */
		ran: records.ran,
		/** An agent's own name for itself ("Claude"), for "Ada via Claude". */
		agentName: (_id: string): string | undefined => undefined,

		/** A record's history, oldest first. */
		history: records.history,
		/** Puts back one change; see `Records.undo`. */
		undo: records.undo,
		/** The last change's number. A screen holding an older one reads again. */
		pulse: records.pulse,
	}
}
export type Board = ReturnType<typeof makeBoard>
