import type { Board } from "@kira/board/Board"
import { waitingName } from "@kira/board/CodeWaiting"
import type { WaitingMessage } from "@kira/board/CodeWaiting"
import * as Effect from "effect/Effect"
import { hostSaid } from "./Checkfu.ts"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { chatNotes } from "./ChatNotes.ts"

// What waits for a session's agent, sent when it rests. One message goes at a time, the oldest, and
// it goes once: it is claimed in the step that picks it, and sent under a name of its own, which
// the host takes once however often it is sent. If the host says it did not take it, it waits
// again. If nobody can say whether it arrived, it stays claimed: shown as maybe sent, and sent
// again only when its person says so (under the same name, so it arrives once either way).

/** What a try at sending came to. `none`: nothing was to go. */
export type Sending = "none" | "sent" | "refused" | "unsure"

/**
 * The host answered that it did not take a message: nothing of it arrived, because it waits on a yes
 * or the host does not have the run, or does not like it. Anything else (no answer in time, a fall,
 * a message of that name already being taken) leaves that unknown.
 */
export const notTaken = (failed: CheckfuError): boolean =>
	(failed.status >= 400 && failed.status < 500 && ![408, 409].includes(failed.status)) ||
	hostSaid(failed)._tag === "AwaitsAction"

/** Sends a message already claimed, and keeps what became of it. */
const deliver = (
	board: Board,
	checkfu: Pick<Checkfu, "message">,
	message: WaitingMessage & { readonly sentBefore: number | null },
	run: string,
	at: number,
): Effect.Effect<Sending> =>
	Effect.suspend(() => {
		board.botAsks.going(message.id, at)
		// a bot's conversation is told what is new for it; a coding session has nothing of the kind
		const along = chatNotes(board, message.session, message.text, at)
		return checkfu
			.message(
				run,
				message.text,
				[],
				waitingName(message.id),
				undefined,
				message.sentWith ?? undefined,
				along.notes,
			)
			.pipe(Effect.tap(() => Effect.sync(() => along.told())))
	}).pipe(
		Effect.map(() => {
			board.codeWaiting.delivered(message.id)
			if (message.sentWith?.kira === undefined) {
				board.hosted.spoke(message.session, at)
			}
			return "sent" as const
		}),
		Effect.catch((error) =>
			Effect.sync((): Sending => {
				if (notTaken(error)) {
					board.codeWaiting.putBack(message.id, message.sentBefore)
					return "refused"
				}
				return "unsure"
			}),
		),
	)

/** The oldest message of a session, if it waits for exactly its agent's rest: sent to its run. */
export const sendNext = (
	board: Board,
	checkfu: Pick<Checkfu, "message">,
	session: string,
	run: string,
	at: number,
): Effect.Effect<Sending> => {
	// stopped at its spending limit, its agent would read nothing: what waits is held until that is put right
	if (board.spendLimits.stopOf(session) !== null) {
		return Effect.succeed("none")
	}
	const next = board.codeWaiting.next(session)
	const claimed = next === undefined ? undefined : board.codeWaiting.claim(next.id, at, "byItself")
	return claimed === undefined ? Effect.succeed("none") : deliver(board, checkfu, claimed, run, at)
}

/**
 * One message, at its person's word: one that was written while its machine was away, or may have
 * been sent already. `none` when it is on its way just now, or is gone.
 */
export const sendOne = (
	board: Board,
	checkfu: Pick<Checkfu, "message">,
	id: string,
	run: string,
	at: number,
): Effect.Effect<Sending> => {
	const claimed = board.codeWaiting.claim(id, at, "pressed")
	return claimed === undefined ? Effect.succeed("none") : deliver(board, checkfu, claimed, run, at)
}
