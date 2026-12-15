import type { Board as TheBoard } from "@kira/board/Board"
import type { PullTell } from "@kira/board/PullComments"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu } from "./Checkfu.ts"
import { turnedAway } from "./CommentSending.ts"
import { isGone } from "./CodeRuns.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How many pull requests one ring sends a message about. */
const TELLS_A_RING = 10

/**
 * The clock that sends a session what was written on its pull request, and the checks that failed
 * there, where its project says "Tell the agent". What is due, what is in it and how often is the
 * board's to say (PullComments.ts); this says it to the host, which takes one name once and reads a
 * message queued behind the turn it is in, or wakes for it. `told` runs after, so open pages read again.
 */
export const makePullClock = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		pullClockOf(board, Option.getOrUndefined(host), told),
	)

const pullClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "message"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const send = (tell: PullTell, now: number) =>
		checkfu.message(tell.run, tell.text, [], tell.batch, "queue", { kira: tell.note }).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.sync(() => board.pullComments.sent(tell.batch, now)),
				onFailure: (failed) =>
					Effect.gen(function* () {
						yield* Effect.logWarning(
							"code: what was written on a change could not be sent to its session",
							{ change: tell.change, session: tell.session },
							failed,
						)
						// one whose end is not known stays claimed, and goes again under its name
						if (isGone(failed) || turnedAway(failed)) {
							board.pullComments.refused(tell.batch)
						}
						if (isGone(failed)) {
							board.code.finished(tell.session, now, "failed")
						}
					}),
			}),
		)
	return [
		{
			name: "pull request comments",
			nextDue: () => Effect.sync(() => board.pullComments.nextDue()),
			tend: (now) =>
				Effect.suspend(() =>
					Effect.forEach(
						board.pullComments.due(now, TELLS_A_RING),
						(change) => {
							const tell = board.pullComments.claimDue(change, now)
							return tell === undefined ? Effect.void : send(tell, now)
						},
						{ discard: true, concurrency: 4 },
					),
				).pipe(Effect.andThen(told)),
		},
	]
}
