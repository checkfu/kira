import { Schema } from "effect"
import type { CodeSession } from "./CodeSessions.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The most a coding session on the agent service may spend, and how hard its agent thinks. A limit is
// a field of the session like its title: its person sets it, its history says so, and it can be undone.
// The service is what holds a session to it, so kira keeps what the service was last told
// (`spend_limit_sent`), and a clock tells it again whenever the two differ. When the service stops a
// session for its limit that is kept too (`limit_stop`): until it is put right nothing more is sent to
// its agent, and what its person writes waits. Amounts are in millionths of a dollar.

/** A cent: the least a limit may be. */
export const SPEND_LIMIT_LEAST = 10_000
/** Ten thousand dollars: the most. */
export const SPEND_LIMIT_MOST = 10_000_000_000
export const SpendLimit = Schema.Int.check(
	Schema.isBetween({ minimum: SPEND_LIMIT_LEAST, maximum: SPEND_LIMIT_MOST }),
)

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

/** Spending limits keep their cents even where charts round to whole dollars. */
export const limitWords = (micros: number): string =>
	micros > 0 && micros < SPEND_LIMIT_LEAST ? "<$0.01" : usd.format(micros / 1_000_000)

/** How hard a model thinks, as the agent service names it; a model without that level gets its nearest. */
export const CodeEffort = Schema.Literals(["low", "medium", "high", "xhigh", "max"])
export type CodeEffort = typeof CodeEffort.Type

/**
 * Why the service stopped a session that has a limit: it `reached` it, or a request was `unpriced`,
 * so nobody can say whether it did. Raising the limit puts the first right; only taking the limit
 * away puts the second right.
 */
export const LimitStop = Schema.Literals(["reached", "unpriced"])
export type LimitStop = typeof LimitStop.Type

/** What a turn's stop reason, in the service's words, says of the session's limit; null for any other. */
export const limitStopOf = (reason: string | undefined): LimitStop | null =>
	reason === "budget_reached" ? "reached" : reason === "budget_unavailable" ? "unpriced" : null

/** Whether the service being told `to`, having been told `was`, lets a session stopped for `stop` go on. */
export const letsGoOn = (stop: LimitStop, was: number | null, to: number | null): boolean =>
	to === null || (stop === "reached" && was !== null && to > was)

/** What a message is refused with, where it can't wait, while its session is stopped at its limit. */
export const LIMIT_STOPPED: Readonly<Record<LimitStop, string>> = {
	reached:
		"This session stopped at its spending limit. Its person raises the limit on its page, then it carries on.",
	unpriced:
		"A request had no price, so this session's limit can't be checked. Its person removes the limit on its page, then it carries on.",
}

/** What is said over the messages that wait, while their session is stopped at its limit. */
export const HELD_AT_LIMIT: Readonly<Record<LimitStop, string>> = {
	reached: "Held: the session stopped at its spending limit. Raise the limit and they go.",
	unpriced:
		"Held: a request had no price, so the limit can't be checked. Remove the limit and they go.",
}

/** A session on the service that is not over, and is not a bot's chat. */
const GOING = "bot IS NULL AND machine IS NULL AND checkfu IS NOT NULL AND state IS NOT 'ended'"

const Untold = Schema.Struct({
	id: Schema.String,
	run: Schema.String,
	limit: Schema.NullOr(Schema.Int),
})
/** A session whose limit the service has not been told, and its run there. */
export type Untold = typeof Untold.Type

export const makeSpendLimits = (sql: Sql, beat: () => void) => {
	const kept = (session: string) =>
		rows(
			sql,
			Schema.Struct({ stop: Schema.NullOr(LimitStop), sent: Schema.NullOr(Schema.Int) }),
			"SELECT limit_stop AS stop, spend_limit_sent AS sent FROM code_sessions WHERE id = ?",
			session,
		)[0]
	return {
		/** Why a session, or a bot's chat, is stopped at its limit; null when it is not. */
		stopOf: (session: string): LimitStop | null => kept(session)?.stop ?? null,

		/** The sessions whose limit is not what the service was last told, oldest first. */
		untold: (take: number): ReadonlyArray<Untold> =>
			rows(
				sql,
				Untold,
				`SELECT id, checkfu AS run, spend_limit AS "limit" FROM code_sessions
				WHERE ${GOING} AND spend_limit IS NOT spend_limit_sent ORDER BY updated_at, id LIMIT ?`,
				take,
			),

		/**
		 * The service was told this limit, as a session started or since. If that lets a stopped session
		 * go on it is stopped no more: answers whether it was, for what waits for it to be sent. Its
		 * row moves then, so a later look at the turn that was stopped does not stop it again.
		 */
		told: (session: string, limit: number | null, at: number): boolean =>
			sql.atomically(() => {
				const was = kept(session)
				if (was === undefined) {
					return false
				}
				sql.run("UPDATE code_sessions SET spend_limit_sent = ? WHERE id = ?", limit, session)
				if (was.stop === null || !letsGoOn(was.stop, was.sent, limit)) {
					return false
				}
				beat()
				sql.run(
					"UPDATE code_sessions SET limit_stop = NULL, updated_at = MAX(updated_at, ?) WHERE id = ?",
					at,
					session,
				)
				return true
			}),
	}
}

/**
 * What a session's `limit_stop` is once its agent is seen to stand some way. At work it is none. At
 * rest it is what the service said of the turn that ended, if that turn ended since the row last
 * moved: the same end read again, after the limit was raised, stops nothing. A session with no limit
 * was not stopped by one, whatever the service says.
 */
export const limitStopAfter = (
	session: Pick<CodeSession, "life" | "limitStop">,
	seen: {
		readonly standing: "working" | "waiting" | "idle"
		readonly hasLimit: boolean
		/** what the service said the turn ended for, and whether it ended since the row last moved */
		readonly ended?: { readonly stop: LimitStop | null; readonly since: boolean } | undefined
	},
): LimitStop | null => {
	if (seen.standing !== "idle") {
		return null
	}
	// at rest already, and nothing ended since: as it was
	if (session.life._tag === "Idle" && seen.ended?.since !== true) {
		return session.limitStop
	}
	return seen.hasLimit ? (seen.ended?.stop ?? null) : null
}
