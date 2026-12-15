import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What each session of an automation's run is known to have spent, in millionths of a dollar. A
// session's spend only goes up. So the most ever read of it stands when a later reading fails, finds
// the session gone, or says less, and a run's budget is compared with all that is known of it.

export const makeRunSpends = (sql: Sql) => ({
	/** Keeps a reading of a session of a run, and answers the most that is known of it. */
	most: (run: string, session: string, micros: number): number =>
		rows(
			sql,
			Schema.Struct({ micros: Schema.Int }),
			`INSERT INTO automation_run_spends (run, session, micros) VALUES (?, ?, ?)
			ON CONFLICT (run, session) DO UPDATE SET micros = MAX(micros, excluded.micros)
			RETURNING micros`,
			run,
			session,
			micros,
		)[0]?.micros ?? micros,
})
