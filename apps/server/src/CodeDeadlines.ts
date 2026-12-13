import type { Board } from "@kira/board/Board"
import { deadlineOf, runIn } from "@kira/board/CodeSessions"
import type { CodeSession, CodeStanding } from "@kira/board/CodeSessions"
import * as Effect from "effect/Effect"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu, HostTurn } from "./Checkfu.ts"
import { stand } from "./CodeRuns.ts"
import type { Clock } from "./Scheduler.ts"

/** How many runs one ring asks the host about. */
export const DEADLINES_A_RING = 20

/** How a run stands, as the host's latest turn says it. */
const standingOf = (turn: HostTurn): CodeStanding =>
	turn.turn === "working" ? "working" : turn.asks ? "waiting" : "idle"

/** The host no longer has the run, or it is already closed. */
const isGone = (error: unknown) =>
	error instanceof CheckfuError && (error.status === 404 || error.status === 410)

/**
 * The clock that ends runs on the host past their deadline (DEADLINES on the board): nobody's
 * run goes on, and costs, forever. The board's rows say when one may be due; the host says how
 * it truly stands, as a run nobody watches may have moved since. One that ended there is kept as
 * ended; one that moved lately counts from then; one past its deadline is ended on the host and
 * kept as ended, for running out of time, or as finished when it sat idle. `told` runs after
 * any of them changed, so open pages read their lists again.
 */
export const makeCodeDeadlines = (
	board: Board,
	checkfu: Pick<Checkfu, "latest" | "end"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const check = (session: CodeSession, run: string, now: number): Effect.Effect<boolean> =>
		checkfu.latest(run).pipe(
			Effect.flatMap((turn) => {
				if (turn.turn === "ended") {
					return Effect.sync(() => {
						board.code.finished(session.id, now, "finished")
						return true
					})
				}
				const standing = standingOf(turn)
				const since = turn.at ?? session.updatedAt
				const { due, why } = deadlineOf(standing, since)
				if (due > now) {
					// it moved since the board last heard: its deadline counts from then
					return Effect.sync(() => {
						stand(board, session.id, standing, Math.max(since, session.updatedAt))
						board.code.heard(session.id, since)
						return true
					})
				}
				return checkfu.end(run).pipe(
					Effect.catchIf(
						(error) => isGone(error) || (error instanceof CheckfuError && error.status === 409),
						() => Effect.void,
					),
					Effect.andThen(
						Effect.sync(() => {
							board.code.finished(session.id, now, why)
							return true
						}),
					),
				)
			}),
			Effect.catch((error) =>
				isGone(error)
					? Effect.sync(() => {
							board.code.finished(session.id, now, "failed")
							return true
						})
					: // a host that is down: the scheduler rings again for a clock still due
						Effect.succeed(false),
			),
		)
	const deadlines: Clock = {
		name: "code deadlines",
		nextDue: () => Effect.sync(() => board.code.nextDeadline()),
		tend: (now) =>
			Effect.forEach(
				board.code.overdue(now, DEADLINES_A_RING),
				(session) => {
					const run = runIn(session.life)
					return run === null ? Effect.succeed(false) : check(session, run, now)
				},
				{ concurrency: 4 },
			).pipe(Effect.flatMap((changed) => (changed.some(Boolean) ? told : Effect.void))),
	}
	return [deadlines]
}
