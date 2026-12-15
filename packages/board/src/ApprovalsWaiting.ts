import { Schema } from "effect"
import { Approval, APPROVAL_LASTS, APPROVAL_COLUMNS, STEP_HELD } from "./Approvals.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A bot's ask for a yes that nobody has answered for a while, as what starts an automation. Waiting
// is a reading of the open asks and no change of one, so it is looked for by the clock that looks
// for records' dates: when each ask has waited as long as the trigger says, it is told once, if it
// is still open at that moment. One answered, taken back or expired is no longer open.

const MINUTE = 60_000

/** How many minutes an ask waits before it is told, where a trigger doesn't say: an hour. */
export const WAITED_USUAL = 60
/** The longest a trigger may wait: an ask is over, unanswered, a day after it was made. */
export const WAITED_MOST = APPROVAL_LASTS / MINUTE - 1

/** How long a trigger waits, in minutes. */
export const Waited = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: WAITED_MOST }))

/** An open ask, and the moment it had waited long enough. */
export interface Waiting {
	readonly approval: Approval
	readonly moment: number
}

/** An automation's own step waits for its yes as a run, so it is not a bot's ask. */
const OPEN = `state = 'asked' AND command <> '${STEP_HELD}'`

/** The asks still open at `by` that had waited `minutes` after `after` and by `by`, earliest first. */
export const waitedBetween = (
	sql: Sql,
	minutes: number,
	after: number,
	by: number,
): ReadonlyArray<Waiting> =>
	rows(
		sql,
		Approval,
		`SELECT ${APPROVAL_COLUMNS} FROM approvals
		WHERE ${OPEN} AND asked_at > ? AND asked_at <= ? ORDER BY asked_at, id`,
		Math.max(after - minutes * MINUTE, by - APPROVAL_LASTS),
		by - minutes * MINUTE,
	).map((approval) => ({ approval, moment: approval.askedAt + minutes * MINUTE }))

/** The first moment after `after` that an open ask will have waited `minutes`; null with none open. */
export const nextWaited = (sql: Sql, minutes: number, after: number): number | null => {
	const [first] = rows(
		sql,
		Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
		`SELECT MIN(asked_at) AS at FROM approvals WHERE ${OPEN} AND asked_at > ?`,
		after - minutes * MINUTE,
	)
	return first === undefined || first.at === null ? null : first.at + minutes * MINUTE
}
