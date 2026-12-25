import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

/** How long after a turn its cost and its bot's budget are read: the service adds the turn's last request a moment late. */
export const SETTLED_AFTER = 5000

/** Reads what a session's turns cost from the last one kept on, and keeps it. Answers whether anything changed. */
export const readCosts = (
	checkfu: Pick<Checkfu, "turnCosts">,
	board: Board,
	session: string,
	run: string,
): Effect.Effect<boolean, CheckfuError> =>
	Effect.suspend(() => checkfu.turnCosts(run, board.costs.lastTurn(session))).pipe(
		Effect.map((turns) => {
			const kept = board.costs.keep(session, turns)
			const context = turns.at(-1)?.context
			return (context !== undefined && board.costs.fills(session, context)) || kept
		}),
	)

/**
 * Keeps what a session's turns cost, once one of them has ended: a coding session's and a bot's chat
 * alike. It is read at once, for the page, and again a moment later (CostClock.ts), when a request that
 * was stopped partway has its price: a chat of one turn has no next turn to make that good. The agent
 * service not answering is never the session's failure: what was kept stands, and the log says so.
 * Answers whether anything changed, for whoever tells the pages.
 */
export const keepCosts = (
	checkfu: Pick<Checkfu, "turnCosts">,
	board: Board,
	session: string,
	run: string,
): Effect.Effect<boolean> =>
	Clock.currentTimeMillis.pipe(
		// written down before the service is asked anything: cut off here, it is read all the same
		Effect.map((now) => board.costs.readAt(session, now + SETTLED_AFTER)),
		Effect.andThen(readCosts(checkfu, board, session, run)),
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("costs: what a session cost could not be read", {
					session,
					...faultOf(error),
				}),
				false,
			),
		),
	)
