import { Schema } from "effect"
import { AskWhole, CodeEvent } from "./CodeFeed.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What the agents on people's machines said, as feed events: of a coding session and of a bot's
// conversation alike, each kept under its session by its place.
//
// What an ask says to its person alone (AgentAsk.whole) has a column of its own, so whatever reads an
// event's payload reads what everybody may. It is there until the ask is over: an event that says so
// takes it out here, and the end of the session or of its machine does in the database (Tables.ts).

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

/** An event as everybody may read it, and what it says to its person alone. */
interface Apart {
	readonly event: CodeEvent
	readonly whole: AskWhole | null
}
const apart = (event: CodeEvent): Apart => {
	if (!event.ask?.whole) {
		return { event, whole: null }
	}
	const { whole, ...ask } = event.ask
	return { event: { ...event, ask }, whole }
}

/** The events that say one call's ask is over. */
const ENDS_ONE = new Set(["user.tool_confirmation", "agent.tool_result"])
/** The events that say no ask is open: a turn begins, or goes on with every ask answered, or its agent is gone. */
const ENDS_ALL = new Set(["user.message", "session.status_running", "session.status_terminated"])

/** Takes out what the asks that an event ends said to their person alone. */
const endAsks = (sql: Sql, id: string, { type, text, toolId }: CodeEvent): void => {
	const open = "UPDATE session_events SET whole = NULL WHERE session = ? AND whole IS NOT NULL"
	if (ENDS_ONE.has(type)) {
		sql.run(`${open} AND json_extract(payload, '$.toolId') = ?`, id, toolId)
	} else if (
		ENDS_ALL.has(type) ||
		// a turn that rests on its asks goes on: any other rest is its end
		(type === "session.status_idle" && text !== "requires_action")
	) {
		sql.run(open, id)
	}
}

const WholeRow = Schema.Struct({
	seq: Schema.Finite,
	payload: Schema.String,
	whole: Schema.NullOr(Schema.fromJsonString(AskWhole)),
})

/** A session's events after a place, a page of them; to its own person, with the whole of each open ask. */
export const eventsAfter = (
	sql: Sql,
	id: string,
	after: number,
	most: number,
	own: boolean,
): ReadonlyArray<CodeEvent> =>
	rows(
		sql,
		WholeRow,
		`SELECT seq, payload, ${own ? "whole" : "NULL AS whole"} FROM session_events WHERE session = ? AND seq > ? ORDER BY seq LIMIT ?`,
		id,
		after,
		most,
	).flatMap(({ seq, payload, whole }) => {
		const parsed: unknown = JSON.parse(payload)
		if (!Schema.is(CodeEvent)(parsed)) {
			return []
		}
		const event = { ...parsed, id: `${id}-${seq}` }
		return [whole === null || !event.ask ? event : { ...event, ask: { ...event.ask, whole } }]
	})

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
		const { event: everyones, whole } = apart(kept)
		endAsks(sql, id, everyones)
		sql.run(
			`INSERT OR IGNORE INTO session_events (session, seq, type, payload, whole)
			VALUES (?1, ?2, ?3, ?4, CASE WHEN EXISTS (SELECT 1 FROM code_sessions WHERE id = ?1 AND state = 'ended') THEN NULL ELSE ?5 END)`,
			id,
			seq,
			everyones.type,
			JSON.stringify(everyones),
			whole === null ? null : JSON.stringify(whole),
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
