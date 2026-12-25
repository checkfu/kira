import type { Board as TheBoard } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { againAfter } from "./Backoff.ts"
import type { Checkfu } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import { faultOf } from "./HostWhy.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"
import { readCosts } from "./SessionCosts.ts"

/** How many sessions one ring reads. */
const COSTS_A_RING = 10
/** How long until costs the service did not give are asked for again: after the first failure; each next waits twice as long, to an hour. */
export const COSTS_AGAIN_AFTER = 60_000
/** The failure after which they are asked for no more, some hours on, until another turn of the session ends. */
export const COSTS_GIVEN_UP_AFTER = 10

/**
 * The clock that reads what a session's turns cost once more, a moment after one ended (SessionCosts.ts),
 * and goes on asking a service that does not answer. When each is due is kept on its row, so a restart
 * forgets none; how often one failed is kept in memory, so after a restart it is asked for as at first.
 */
export const makeCostClock = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		Option.match(host, {
			onNone: () => [],
			onSome: (checkfu) => [costClockOf(board, checkfu, told)],
		}),
	)

const costClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "turnCosts">,
	told: Effect.Effect<void>,
): Clock => {
	const failures = new Map<string, number>()
	const read = (
		{ session, run }: { readonly session: string; readonly run: string },
		now: number,
	) => {
		const done = () => {
			failures.delete(session)
			board.costs.readDone(session, now)
		}
		return readCosts(checkfu, board, session, run).pipe(
			Effect.map((changed) => {
				done()
				return changed
			}),
			Effect.catch((error) =>
				Effect.as(
					Effect.andThen(
						Effect.logWarning("costs: what a session cost could not be read", {
							session,
							...faultOf(error),
						}),
						Effect.sync(() => {
							const count = failedAgain(failures.get(session) ?? 0, error)
							if (isGone(error) || count >= COSTS_GIVEN_UP_AFTER) {
								done()
								return
							}
							failures.set(session, count)
							board.costs.readAt(session, now + againAfter(COSTS_AGAIN_AFTER, count))
						}),
					),
					false,
				),
			),
		)
	}
	return {
		name: "what sessions cost",
		nextDue: () => Effect.sync(() => board.costs.nextRead()),
		tend: (now) =>
			Effect.flatMap(
				Effect.suspend(() =>
					Effect.forEach(board.costs.toRead(now, COSTS_A_RING), (each) => read(each, now), {
						concurrency: 4,
					}),
				),
				(changed) => (changed.includes(true) ? told : Effect.void),
			),
	}
}
