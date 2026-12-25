import type { Board as TheBoard } from "@kira/board/Board"
import type { Untold } from "@kira/board/SpendLimits"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { againAfter, TOLD_AFTER } from "./Backoff.ts"
import { isGone } from "./CodeRuns.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { Board, Host } from "./Services.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"

/** How many sessions' limits one ring tells the host. */
const LIMITS_A_RING = 20
/** How long until a limit the host did not take is told again: after the first failure; each next waits twice as long. */
export const LIMIT_AGAIN_AFTER = 60_000

/**
 * The clock that tells the agent service a session's spending limit once its person changed it. A
 * change is a field of the session, made and undone as any other; this is what carries it there, so
 * it holds whether or not the service could be reached at that moment. One it would not take is told
 * again a minute on, then two, then four, to an hour; after the fifth failure its person is told in words
 * that the limit is not on the service, and what they can do. When the new limit lets a stopped session go on, what waited for its agent is
 * sent, the oldest, which is what starts it again: a limit starts no turn by itself. With every limit
 * told, the clock wants nothing.
 *
 * When one was last tried is kept in memory: after a restart each is due at once.
 */
export const makeLimitClock = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		limitClockOf(board, Option.getOrUndefined(host), told),
	)

const limitClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "limitSpend" | "message"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tried = new Map<string, number>()
	/** how many times in a row a session's limit was refused or could not be told */
	const failures = new Map<string, number>()
	const dueAt = ({ id }: Untold): number => {
		const last = tried.get(id)
		return last === undefined ? 0 : last + againAfter(LIMIT_AGAIN_AFTER, failures.get(id) ?? 1)
	}
	/** Another failure: counted, and said in words to the session's person at the fifth. */
	const failed = (id: string, error: CheckfuError, now: number) => {
		const before = failures.get(id) ?? 0
		const count = failedAgain(before, error)
		failures.set(id, count)
		return Effect.andThen(
			Effect.logWarning(`code: the spending limit of ${id} could not be told: ${error.message}`),
			Effect.sync(() => {
				const owner = board.code.get(id)?.owner
				if (count === TOLD_AFTER && count > before && owner !== undefined) {
					board.notices.fromCode(
						{
							person: owner,
							session: id,
							said: `kira could not put this session's spending limit on the agent service after ${TOLD_AFTER} tries, so it may run past it. It tries again every hour; changing the limit starts it afresh.`,
							key: `limit_unsent:${id}:${now}`,
						},
						now,
					)
					// a notice writes no change line: open pages read the inbox again only when the pulse moves
					board.beat()
				}
			}),
		)
	}
	const tell = ({ id, run, limit }: Untold, now: number) => {
		tried.set(id, now)
		return checkfu.limitSpend(run, limit).pipe(
			Effect.flatMap(() => {
				tried.delete(id)
				failures.delete(id)
				return board.spendLimits.told(id, limit, now)
					? Effect.asVoid(sendNext(board, checkfu, id, run, now))
					: Effect.void
			}),
			Effect.catch((error) =>
				isGone(error)
					? // the service let the session go: there is nothing to limit, and its page offers a new one
						Effect.sync(() => {
							tried.delete(id)
							failures.delete(id)
							board.code.finished(id, now, "failed")
						})
					: failed(id, error, now),
			),
		)
	}
	return [
		{
			name: "spending limits",
			nextDue: () =>
				Effect.sync(() => {
					const untold = board.spendLimits.untold(LIMITS_A_RING)
					return untold.length === 0 ? null : Math.min(...untold.map(dueAt))
				}),
			tend: (now) =>
				Effect.suspend(() => {
					const due = board.spendLimits.untold(LIMITS_A_RING).filter((each) => dueAt(each) <= now)
					return due.length === 0
						? Effect.void
						: Effect.forEach(due, (each) => tell(each, now), {
								discard: true,
								concurrency: 4,
							}).pipe(Effect.andThen(told))
				}),
		},
	]
}
