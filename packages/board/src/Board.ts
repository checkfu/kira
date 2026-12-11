import { Schema } from "effect"
import { makeAgents } from "./Agents.ts"
import { codeSessionType, makeCodeSessions } from "./CodeSessions.ts"
import { makePeople, peopleOnly } from "./People.ts"
import { backup, restore } from "./Backup.ts"
import type { Backup } from "./Backup.ts"
import { makeProjects, projectType } from "./Projects.ts"
import { makeRecords } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { migrate, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { MIGRATIONS } from "./Tables.ts"
import type { Actor } from "./Values.ts"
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
	const people = makePeople(sql)
	const agents = makeAgents(sql, people)
	const records = makeRecords(sql, [taskType(sql), projectType(sql), codeSessionType(sql)])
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
		code: makeCodeSessions(sql, records),

		people,
		agents,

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
		agentName: (id: string): string | undefined => agents.get(id)?.client,

		/** A record's history, oldest first. */
		history: records.history,
		/** Puts back one change; see `Records.undo`. */
		undo: records.undo,
		/** Puts back the person's own latest change not yet put back; see `Records.undoLast`. */
		undoLast: (actor: Actor, key: string) => {
			peopleOnly(actor)
			return records.undoLast(actor, key)
		},
		/** The last change's number. A screen holding an older one reads again. */
		pulse: records.pulse,
	}
}
export type Board = ReturnType<typeof makeBoard>
