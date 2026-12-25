import { Schema } from "effect"
import { emailOf } from "./People.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * The chat a bot is working in now: its latest with its person, with a run on the host. Never one on
 * its person's own machine, where nothing another bot or helper says goes. The chats of
 * helpers that are copies of it are left out until it has heard from them: what it starts meanwhile
 * is told in the chat it started them from, not in one of theirs.
 */
export const workingIn = (sql: Sql, bot: string, person: string): string | undefined =>
	rows(
		sql,
		Schema.Struct({ id: Schema.String }),
		`SELECT id FROM code_sessions WHERE bot = ? AND owner = ? AND checkfu IS NOT NULL AND machine IS NULL
			AND id NOT IN (SELECT p.session FROM bot_helpers p JOIN bot_helper_sets s ON s.id = p.helper_set
				WHERE s.bot = code_sessions.bot AND s.told_at IS NULL)
		ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
		bot,
		emailOf(person),
	)[0]?.id
