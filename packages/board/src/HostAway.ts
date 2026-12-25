import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The agent service away for a while, as the board keeps it: what could not be begun and is tried again
// by itself (`away_at`, HostedBots.ts), and since when the service has said nothing of a session.

/**
 * How long the agent service may be away before kira gives up on what it was to do at a time, or on the
 * end of a turn: longer, and a task's time is past, and a turn's answer is its page's to find.
 */
export const HOST_AWAY_MOST = 4 * 60 * 60_000
/** How long what a person or a bot wrote waits to begin: theirs is not late after a night. */
export const WORDS_WAIT_MOST = 24 * 60 * 60_000

/** A failure that is only the service's being away: the row is tried again by itself. */
export const WAITS_ON_HOST = "failure IS NOT NULL AND away_at IS NOT NULL"
/** A row's failure, for whoever acts on its end: none while it is only waiting for the service. */
export const FAILED_FOR_GOOD = (row: string): string =>
	`CASE WHEN ${row}.away_at IS NULL THEN ${row}.failure END`

/** Why a conversation that is not tried again by itself did not begin: its person may still try. */
export const NEVER_BEGAN = "The agent service didn't answer, and kira has stopped trying by itself."

/** A silence shorter than this took no time from whoever was to answer. */
const SHORT = 5 * 60_000

const Silence = Schema.Struct({
	since: Schema.NullOr(Schema.Int),
	spokeAt: Schema.NullOr(Schema.Int),
})

/** Since when the service has said nothing of a session: kept, as a workspace that slept forgets the rest. */
export const makeHostSilence = (sql: Sql) => {
	const of = (session: string) =>
		rows(
			sql,
			Silence,
			"SELECT since, spoke_at AS spokeAt FROM host_silences WHERE session = ?",
			session,
		)[0]
	return {
		/** It was asked about a session and gave no answer: since when it has given none. */
		unanswered: (session: string, now: number): number => {
			const since = of(session)?.since ?? null
			if (since !== null) {
				return since
			}
			sql.run(
				`INSERT INTO host_silences (session, since) VALUES (?, ?)
				ON CONFLICT (session) DO UPDATE SET since = excluded.since`,
				session,
				now,
			)
			return now
		},

		/**
		 * It answered. When it last came back after a silence, and 0 when it never did: time a person is
		 * given to answer counts from there, as they could not while the service was away.
		 */
		answered: (session: string, now: number): number => {
			const silence = of(session)
			if (silence === undefined || silence.since === null) {
				return silence?.spokeAt ?? 0
			}
			const spokeAt = now - silence.since >= SHORT ? now : silence.spokeAt
			sql.run(
				"UPDATE host_silences SET since = NULL, spoke_at = ? WHERE session = ?",
				spokeAt,
				session,
			)
			return spokeAt ?? 0
		},
	}
}
