import { receiptsOf } from "@kira/board/ChatMade"
import type { MadeReceipt } from "@kira/board/ChatMade"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

// Which lines of history a run's agent steps wrote. A call at the door says whose it is and not
// which session made it, so nothing is known while it is made; but the door answers a bot that
// lives on the agent service with a receipt, the lines its act wrote, and the session keeps its
// calls and their answers. A run that is over is given the lines of its own sessions' receipts.

/**
 * The receipts these sessions were answered. A session that can't be read now gives none, and the
 * log says so: its changes are then said to be the bot's alone, never guessed to be the run's.
 */
export const receiptsIn = (
	checkfu: Pick<Checkfu, "actAnswers">,
	sessions: Iterable<string>,
): Effect.Effect<ReadonlyArray<MadeReceipt>> =>
	Effect.map(
		Effect.forEach(
			new Set(sessions),
			(session) =>
				checkfu.actAnswers(session).pipe(
					Effect.map((answers) => answers.flatMap(receiptsOf)),
					Effect.catch((error) =>
						Effect.as(
							Effect.logWarning("automations: what a session changed could not be read", {
								session,
								...faultOf(error),
							}),
							[],
						),
					),
				),
			{ concurrency: 4 },
		),
		(receipts) => receipts.flat(),
	)
