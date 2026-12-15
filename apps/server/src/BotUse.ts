import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { keepCosts } from "./SessionCosts.ts"

/**
 * Counts what a bot's chat has used so far, when a turn of it ends: the host's running total for
 * its session, kept on the chat. A count the host does not give now is not an error of the chat:
 * the total is read again when its next turn ends. What the turn cost is kept beside it.
 */
export const usedBy = (
	checkfu: Pick<Checkfu, "used" | "turnCosts">,
	board: Board,
	chat: string,
	run: string,
) =>
	checkfu.used(run).pipe(
		Effect.map((tokens) => board.hosted.used(chat, tokens)),
		Effect.ignore,
		Effect.andThen(keepCosts(checkfu, board, chat, run)),
		Effect.asVoid,
	)
