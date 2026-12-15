import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"

// Which lines of history a run's agent steps wrote. A call at the door says whose it is and not
// which session made it, so nothing is known while it is made; but the door answers a bot that
// lives on the agent service with a receipt, the lines its act wrote, and the session keeps its
// calls and their answers. A run that is over is given the lines of its own sessions' receipts.

/** The lines of history one act wrote: the first and the last, by their place in it. */
export interface Receipt {
	readonly from: number
	readonly to: number
}

// as the door writes it: inside an answer's words a quote is escaped, so no title can look like one
const RECEIPT = /"receipt":"(\d{1,15})-(\d{1,15})"/gu

/** The receipts in an act's answer. One cut short by the agent service may have lost some. */
export const receiptsOf = (answer: string): ReadonlyArray<Receipt> =>
	[...answer.matchAll(RECEIPT)].map(([, from, to]) => ({ from: Number(from), to: Number(to) }))

/**
 * The receipts these sessions were answered. A session that can't be read now gives none, and the
 * log says so: its changes are then said to be the bot's alone, never guessed to be the run's.
 */
export const receiptsIn = (
	checkfu: Pick<Checkfu, "actAnswers">,
	sessions: Iterable<string>,
): Effect.Effect<ReadonlyArray<Receipt>> =>
	Effect.map(
		Effect.forEach(
			new Set(sessions),
			(session) =>
				checkfu.actAnswers(session).pipe(
					Effect.map((answers) => answers.flatMap(receiptsOf)),
					Effect.catch((error) =>
						Effect.as(
							Effect.logWarning(
								`automations: what session ${session} changed could not be read: ${error.message}`,
							),
							[],
						),
					),
				),
			{ concurrency: 4 },
		),
		(receipts) => receipts.flat(),
	)
