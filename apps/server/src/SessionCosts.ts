import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

/**
 * Keeps what a session's turns cost, once one of them has ended: a coding session's and a bot's chat
 * alike. Read from the last turn kept on, so a reading that failed is made good by the next. The
 * agent service not answering is never the session's failure: what was kept stands, and the log says
 * so. Answers whether anything changed, for whoever tells the pages.
 */
export const keepCosts = (
	checkfu: Pick<Checkfu, "turnCosts">,
	board: Board,
	session: string,
	run: string,
): Effect.Effect<boolean> =>
	Effect.suspend(() => checkfu.turnCosts(run, board.costs.lastTurn(session))).pipe(
		Effect.map((turns) => {
			const kept = board.costs.keep(session, turns)
			const context = turns.at(-1)?.context
			return (context !== undefined && board.costs.fills(session, context)) || kept
		}),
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
