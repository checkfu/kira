import type { Board } from "@kira/board/Board"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { personFor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { chatOfMachineRun } from "@kira/board/BotEngine"
import { askBoard } from "./Answered.ts"
import { keepingChat } from "./BotFeedKeeping.ts"
import type { Checkfu } from "./BotRoutes.ts"
import { forgets } from "./Checkfu.ts"
import { decided } from "./FileGate.ts"
import { onScreen } from "./Callers.ts"

// What the workspace decides and keeps of a bot chat's feed, as CodeFeedGate.ts does for a session's:
// the Worker carries the feed, and the workspace is woken for these calls alone.

export const makeBotFeedGate = (board: Board, checkfu: Checkfu, told: Effect.Effect<void>) => {
	const keeping = keepingChat(board, checkfu, told)
	return {
		/**
		 * Whether this member may follow a chat's feed: a chat is its person's alone, but one a bot's
		 * retirement ended is still read. Nothing to follow until it has a run: the screen asks again.
		 */
		opening: (id: string, caller: string) =>
			decided(
				Effect.gen(function* () {
					const at = yield* Clock.currentTimeMillis
					const actor = yield* askBoard(() => onScreen(board, caller, at))
					const chat = yield* askBoard(() => board.hosted.readChat(id, actor))
					return {
						run: chat.run,
						after: board.hosted.feedAfter(id),
						own: chat.person === personFor(actor),
					}
				}),
			),
		/** One item of a chat's feed that says something the board keeps (`chatFeedMatters`). */
		saw: (id: string, item: CodeFeedItem) =>
			Effect.suspend(() => {
				const run = board.hosted.chat(id)?.run ?? null
				// how one on its person's machine stands, the machine says itself (MachineRoutes.ts)
				return run === null || chatOfMachineRun(run) !== null ? Effect.void : keeping(id, run, item)
			}),
		/**
		 * The host no longer has a chat's run. One that waited for its person has nothing left to answer,
		 * so it rests, with no new answer in it. Asked once more, as any "not found" ends a feed, and only
		 * the host's own word for this run says that it is gone.
		 */
		gone: (id: string) =>
			Effect.suspend(() => {
				const chat = board.hosted.chat(id)
				const run = chat?.run ?? null
				if (chat?.standing !== "waiting" || run === null || chatOfMachineRun(run) !== null) {
					return Effect.void
				}
				return checkfu.asks(run).pipe(
					Effect.asVoid,
					Effect.catch((error) => {
						const now = board.hosted.chat(id)
						if (!forgets(error, [run]) || now?.run !== run || now.standing !== "waiting") {
							return Effect.void
						}
						board.hosted.waitsForNothing(id)
						return told
					}),
				)
			}),
	}
}
