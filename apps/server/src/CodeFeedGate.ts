import type { Board } from "@kira/board/Board"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { runIn, whereRuns } from "@kira/board/CodeSessions"
import { personFor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { Answered, askBoard } from "./Answered.ts"
import type { Checkfu } from "./CodeRoutes.ts"
import { makeFeedKeeping } from "./CodeFeedKeeping.ts"
import { decided } from "./FileGate.ts"
import { onScreen } from "./Callers.ts"

// What the workspace decides and keeps of a session's feed, so the server's Worker can carry the
// feed itself: a long stream held open then holds up nothing here, and the workspace is woken only
// for these calls. It never holds the feed.

/**
 * Whether this member may follow a session's feed: nothing in a workspace is private between its
 * members, but the caller must be one. Nothing to follow when it has no run yet, or its run went
 * away on the host: asking the host for it again would only be told so again.
 */
export const makeFeedOpening = (board: Board) => (id: string, caller: string) =>
	decided(
		Effect.gen(function* () {
			const at = yield* Clock.currentTimeMillis
			const actor = yield* askBoard(() => onScreen(board, caller, at))
			const session = board.code.get(id)
			if (session === undefined) {
				return yield* new Answered({ status: 404, message: "No such session" })
			}
			// an agent that is not in a terminal says its own feed: the route follows the session,
			// not a run on the host
			const said = whereRuns(session) === "agent" ? `machine:${id}` : null
			const run = runIn(session.life)
			const place = said ?? run
			return {
				run: place === null || session.endedWhy === "failed" ? null : place,
				own: session.owner === personFor(actor),
			}
		}),
	)

export const makeCodeFeedGate = (board: Board, checkfu: Checkfu, told: Effect.Effect<void>) => {
	const keeping = makeFeedKeeping(board, checkfu, told)
	return {
		opening: makeFeedOpening(board),
		/** One item of a feed that says something the board keeps (`feedMatters`). */
		saw: (id: string, item: CodeFeedItem) =>
			Effect.suspend(() => {
				const session = board.code.get(id)
				const run = session === undefined ? null : runIn(session.life)
				return session === undefined || run === null
					? Effect.void
					: Effect.andThen(keeping.item(id, item), keeping.plan(id, session, run, item))
			}),
		/** The host no longer has the run. */
		gone: (id: string) => keeping.gone(id),
	}
}
