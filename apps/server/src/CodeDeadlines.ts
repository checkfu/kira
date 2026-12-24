import type { Board as TheBoard } from "@kira/board/Board"
import { deadlineOf, runIn } from "@kira/board/CodeSessions"
import type { CodeSession, EndedWhy } from "@kira/board/CodeSessions"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu } from "./Checkfu.ts"
import { isGone, look } from "./CodeRuns.ts"
import type { LookedBy } from "./CodeRuns.ts"
import { recovering } from "./Recover.ts"
import { Board, Host } from "./Services.ts"
import { NothingDone } from "./Scheduler.ts"
import type { Clock } from "./Scheduler.ts"

/** How many runs one ring asks the host about. */
const DEADLINES_A_RING = 20

/**
 * The clock that ends runs on the host past their deadline (DEADLINES on the board): nobody's
 * run goes on, and costs, forever. The board's rows say when one may be due; the host says how
 * it truly stands, as a run nobody watches may have moved since. One that ended there is kept as
 * ended; one that moved lately counts from then; one past its deadline is ended on the host and
 * kept as ended, for running out of time, or as finished when it sat idle (as unanswered when it
 * sat idle because it was stopped waiting on its person's yes). An idle run is kept 14 days, asleep
 * after the first hour (nothing is ended or thrown away then), and is looked at once more just
 * before it is ended, in case a message woke it meanwhile. `told` runs after
 * any of them changed, so open pages read their lists again.
 */
export const makeCodeDeadlines = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		codeDeadlinesOf(board, Option.getOrUndefined(host), told),
	)

const codeDeadlinesOf = (
	board: TheBoard,
	checkfu: (LookedBy & Pick<Checkfu, "end">) | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	/** The hours its project allows a run at work, as they stand when the clock reads them. */
	const hoursOf = (session: CodeSession): number | null =>
		session.project === null ? null : (board.projects.get(session.project)?.session_hours ?? null)
	/** Whether anything was settled: a host that is down leaves it due, for the next ring. */
	const check = (session: CodeSession, run: string, now: number): Effect.Effect<boolean> =>
		look(board, checkfu, session, run, now).pipe(
			Effect.flatMap((looked) => {
				if (looked._tag === "Down") {
					return Effect.succeed(false)
				}
				if (looked._tag !== "Stands") {
					return Effect.succeed(true)
				}
				const { due, why } = deadlineOf(looked.standing, looked.since, hoursOf(session))
				if (due > now) {
					// it moved since the board last heard: its deadline counts from then
					return Effect.succeed(true)
				}
				// Ending throws its machine's files away, and a message may have woken it since it was
				// looked at: it is looked at once more, and ended only if it still stands past its deadline
				return look(board, checkfu, session, run, now).pipe(
					Effect.flatMap((again) =>
						again._tag === "Down"
							? Effect.succeed(false)
							: again._tag !== "Stands" ||
								  deadlineOf(again.standing, again.since, hoursOf(session)).due > now
								? Effect.succeed(true)
								: end(session, run, now, why, again.unanswered),
					),
				)
			}),
		)
	const end = (
		session: CodeSession,
		run: string,
		now: number,
		why: EndedWhy,
		unanswered: boolean,
	): Effect.Effect<boolean> =>
		checkfu.end(run).pipe(
			Effect.catchIf(
				(error) => isGone(error) || (error instanceof CheckfuError && error.status === 409),
				() => Effect.void,
			),
			Effect.andThen(
				Effect.sync(() => {
					// one that sat idle since it was stopped waiting on its person's yes did not finish:
					// it ended waiting for that yes
					board.code.finished(
						session.id,
						now,
						why === "finished" && unanswered ? "unanswered" : why,
					)
					return true
				}),
			),
			// the host could not be asked to end it: tried again when the clock next rings, for as
			// long as it takes (a run past its deadline goes on costing until the host ends it),
			// and said each time, so a run that will not end can be seen
			recovering(
				"code deadlines: a run is past its deadline and the host would not end it",
				false,
				"Warn",
			),
			Effect.annotateLogs({ session: session.id }),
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
			).pipe(
				Effect.flatMap((settled) =>
					settled.some(Boolean)
						? told
						: settled.length === 0
							? Effect.void
							: Effect.fail(new NothingDone({ why: "the agent service ended no overdue run" })),
				),
			),
	}
	return [deadlines]
}
