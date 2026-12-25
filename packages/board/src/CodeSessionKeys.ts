import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"

// kira's tools in a session on a person's machine, which its person gave it as they started it. Its
// machine asks for a key once the session is to start; the board keeps the key's digest on the session,
// and the door opens for it while the session runs. Each such session on a machine acts as one bot of
// that machine's, which reads and posts messages and changes nothing else: its person sees it among
// their bots, and disconnecting it there closes the door to all of them.

/** What the door opens for: a session given kira's tools that has not ended, on a standing machine. */
const OPEN = `s.bot IS NULL AND s.tools = 1 AND s.archived = 0 AND (s.state IS NULL OR s.state <> 'ended')
	AND m.revoked_at IS NULL`

export const makeCodeSessionKeys = (sql: Sql) => ({
	/** Whether its person gave this session kira's tools. */
	given: (session: string): boolean =>
		rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			"SELECT id FROM code_sessions WHERE id = ? AND tools = 1",
			session,
		).length > 0,

	/**
	 * The key its machine was given for a session, by its digest: the one before it no longer opens.
	 * Only for a session of that machine's that its person gave kira's tools and that has not ended.
	 * The machine's bot is made, read only, under `bot`, an id the caller made, when it has none that is
	 * still connected.
	 */
	keyed: (
		session: string,
		machine: string,
		made: { readonly digest: string; readonly bot: string },
		at: number,
	) => {
		const [found] = rows(
			sql,
			Schema.Struct({ owner: Email, name: Schema.String, bot: Schema.NullOr(BotId) }),
			`SELECT s.owner, m.name, b.id AS bot FROM code_sessions s JOIN machines m ON m.id = s.machine
			LEFT JOIN bots b ON b.id = m.bot AND b.connected = 1
			WHERE s.id = ? AND s.machine = ? AND ${OPEN}`,
			session,
			machine,
		)
		if (found === undefined) {
			throw refusal(
				"NotFound",
				"This session has no key to kira's tools: it was not given them, or it has ended.",
			)
		}
		if (found.bot === null) {
			if (!Schema.is(BotId)(made.bot)) {
				throw refusal("BadInput")
			}
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, ?, 0, 1)",
				made.bot,
				`Code on ${found.name}`.slice(0, 200),
				found.owner,
				at,
			)
			sql.run("UPDATE machines SET bot = ? WHERE id = ?", made.bot, machine)
			// a bot its person disconnected stays so: what its sessions held does not open the new one
			sql.run(
				"UPDATE code_sessions SET key_digest = NULL WHERE machine = ? AND id <> ?",
				machine,
				session,
			)
		}
		sql.run("UPDATE code_sessions SET key_digest = ? WHERE id = ?", made.digest, session)
	},

	/** The bot and person a session's key opens the door for, and which session, while it may have it. */
	byKey: (
		keyDigest: string,
	): { readonly bot: string; readonly person: string; readonly session: string } | undefined => {
		const [found] = rows(
			sql,
			Schema.Struct({ bot: BotId, person: Email, session: Schema.String }),
			`SELECT m.bot, s.owner AS person, s.id AS session FROM code_sessions s JOIN machines m ON m.id = s.machine
			WHERE s.key_digest = ? AND m.bot IS NOT NULL AND ${OPEN}`,
			keyDigest,
		)
		return found
	},
})
export type CodeSessionKeys = ReturnType<typeof makeCodeSessionKeys>
