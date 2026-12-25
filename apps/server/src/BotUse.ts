import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { keepCosts, SETTLED_AFTER } from "./SessionCosts.ts"

/**
 * Counts what a bot's chat has used so far, when a turn of it ends. What the turn cost is kept, its
 * bot's budget, if it has a monthly limit, is to be read (BotBudgetClock.ts), and the host's running
 * total for its session is kept on the chat. A total the host does not give now is not an error of the
 * chat: it is read again when its next turn ends.
 */
export const usedBy = (
	checkfu: Pick<Checkfu, "used" | "turnCosts">,
	board: Board,
	chat: string,
	run: string,
) =>
	Clock.currentTimeMillis.pipe(
		// written down before the host is asked anything: cut off here, the limit is read all the same
		Effect.map((now) => board.botBudgets.look(chat, now + SETTLED_AFTER)),
		Effect.andThen(keepCosts(checkfu, board, chat, run)),
		Effect.andThen(checkfu.used(run)),
		Effect.map((tokens) => board.hosted.used(chat, tokens)),
		Effect.ignore,
	)

/** A chat put to rest while the host could not say how its turn ended: what it used is asked for until the host answers. */
export const usedUnseen = (board: Board, chat: string, now: number): void => {
	board.botBudgets.look(chat, now)
	board.costs.readAt(chat, now)
}
