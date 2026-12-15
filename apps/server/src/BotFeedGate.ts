import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { askBoard } from "./Answered.ts"
import { usedBy } from "./BotUse.ts"
import type { Checkfu } from "./Checkfu.ts"
import { standingAfter } from "./CodeRuns.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import type { FeedGate } from "./Feeds.ts"
import { decided } from "./FileGate.ts"

/** What the workspace does as a chat with a bot is followed (Feeds.ts). */
export const makeBotFeedGate = (
	board: Board,
	checkfu: Pick<Checkfu, "message" | "used" | "turnCosts">,
	/** runs after the board changed, so open pages read their lists again */
	told: Effect.Effect<void> = Effect.void,
): FeedGate<never, never> => ({
	following: (id, caller) =>
		decided(
			Effect.gen(function* () {
				const at = yield* Clock.currentTimeMillis
				const actor = yield* askBoard(() => board.bots.admit(caller, null, "screen", at))
				// a bot that is retired or gone says no more, and what it said stays
				const { run } = yield* askBoard(() => board.hosted.readChat(id, actor))
				return { run }
			}),
		),
	heard: (id, run, event) => {
		const standing = standingAfter(event)
		if (standing === undefined) {
			return Effect.void
		}
		// how its bot stands, kept as it is seen, so its row says it without opening the chat
		return Effect.flatMap(Clock.currentTimeMillis, (at) =>
			Effect.sync(() => board.hosted.stood(id, standing, at)).pipe(
				// a turn that ended has its use counted; one at work is counted when it ends
				Effect.andThen(standing === "working" ? Effect.void : usedBy(checkfu, board, id, run)),
				// at rest, what waited for it goes, the oldest, once
				Effect.andThen(
					standing === "idle" ? Effect.ignore(sendNext(board, checkfu, id, run, at)) : Effect.void,
				),
				Effect.andThen(told),
			),
		)
	},
	// a chat has no end of its own to keep
	gone: () => Effect.void,
})
