import type { Board } from "@kira/board/Board"
import type { Untold } from "@kira/board/SpendLimits"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import type { Clock } from "./Scheduler.ts"

/** How many sessions' limits one ring tells the host. */
export const LIMITS_A_RING = 20
/** How long until a limit the host did not take is told again. */
export const LIMIT_AGAIN_AFTER = 60_000

/**
 * The clock that tells the agent service a session's spending limit once its person changed it. A
 * change is a field of the session, made and undone as any other; this is what carries it there, so
 * it holds whether or not the service could be reached at that moment. One it would not take is told
 * again a minute on. When the new limit lets a stopped session go on, what waited for its agent is
 * sent, the oldest, which is what starts it again: a limit starts no turn by itself. With every limit
 * told, the clock wants nothing.
 *
 * When one was last tried is kept in memory: after a restart each is due at once.
 */
export const makeLimitClock = (
	board: Board,
	checkfu: Pick<Checkfu, "limitSpend" | "message"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tried = new Map<string, number>()
	const dueAt = ({ id }: Untold): number => {
		const last = tried.get(id)
		return last === undefined ? 0 : last + LIMIT_AGAIN_AFTER
	}
	const tell = ({ id, run, limit }: Untold, now: number) => {
		tried.set(id, now)
		return checkfu.limitSpend(run, limit).pipe(
			Effect.flatMap(() => {
				tried.delete(id)
				return board.spendLimits.told(id, limit, now)
					? Effect.asVoid(sendNext(board, checkfu, id, run, now))
					: Effect.void
			}),
			Effect.catch((error) =>
				isGone(error)
					? // the service let the session go: there is nothing to limit, and its page offers a new one
						Effect.sync(() => {
							tried.delete(id)
							board.code.finished(id, now, "failed")
						})
					: Effect.logWarning(
							`code: the spending limit of ${id} could not be told: ${error.message}`,
						),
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
