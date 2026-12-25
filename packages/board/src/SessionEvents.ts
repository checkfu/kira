import { Schema } from "effect"
import { CodeEvent } from "./CodeFeed.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What the agents on people's machines said, as feed events: of a coding session and of a bot's
// conversation alike, each kept under its session by its place.

/** The longest text one stored event keeps: a row stays well under a Durable Object's 2 MB value limit. */
export const EVENT_TEXT_MOST = 200_000
/** The most events one session keeps; the oldest go as newer ones come. */
export const SESSION_EVENTS_MOST = 20_000

/** The place of the last event kept of a session; 0 with none. */
export const lastSeqOf = (sql: Sql, id: string): number => {
	const [row] = rows(
		sql,
		Schema.Struct({ seq: Schema.Finite }),
		"SELECT COALESCE(MAX(seq), 0) AS seq FROM session_events WHERE session = ?",
		id,
	)
	return row?.seq ?? 0
}

/**
 * Keeps events, oldest first, in the machine's own words. Each takes the next place; a repeat is read
 * as nothing, so the machine may say a batch twice without doubling it. In one write of its caller's.
 */
export const keepEvents = (sql: Sql, id: string, events: ReadonlyArray<CodeEvent>): void => {
	let seq = lastSeqOf(sql, id)
	for (const event of events) {
		const said = Schema.is(CodeEvent)(event) ? event : null
		if (said === null || said.seq <= seq) {
			continue
		}
		seq = said.seq
		// one row stays under the object's limit: a longer text is cut, not refused, or a
		// batch would half go in and its feed would never move again
		const kept =
			said.text.length > EVENT_TEXT_MOST
				? { ...said, text: `${said.text.slice(0, EVENT_TEXT_MOST)} [cut]` }
				: said
		sql.run(
			"INSERT OR IGNORE INTO session_events (session, seq, type, payload) VALUES (?, ?, ?, ?)",
			id,
			seq,
			kept.type,
			JSON.stringify(kept),
		)
	}
	// its words are read again for search, though its row may not have moved (Said.ts)
	sql.run("UPDATE code_sessions SET said_at = 0 WHERE id = ? AND said_at <> 0", id)
	// the oldest go past the most one session keeps: a feed that resumes from before them
	// gets what is left
	sql.run(
		"DELETE FROM session_events WHERE session = ? AND seq <= ?",
		id,
		seq - SESSION_EVENTS_MOST,
	)
}
