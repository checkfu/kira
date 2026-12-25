import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { keepCosts } from "./SessionCosts.ts"

/** How long after a turn its bot's budget is read: the service adds the turn's last request a moment late. */
export const SETTLED_AFTER = 5000

/**
 * Counts what a bot's chat has used so far, when a turn of it ends: the host's running total for
 * its session, kept on the chat. A count the host does not give now is not an error of the chat:
 * the total is read again when its next turn ends. What the turn cost is kept beside it, and its
 * bot's budget, if it has a monthly limit, is to be read (BotBudgetClock.ts).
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
		Effect.andThen(checkfu.used(run)),
		Effect.map((tokens) => board.hosted.used(chat, tokens)),
		Effect.ignore,
		Effect.andThen(keepCosts(checkfu, board, chat, run)),
	)
