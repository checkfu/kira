import type { Board } from "@kira/board/Board"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./BotRoutes.ts"
import { usedBy } from "./BotUse.ts"
import { standingAfter } from "./CodeRuns.ts"
import { sendNext } from "./CodeWaitingSend.ts"

/** How old an event may be and still say how a chat's bot stands now. */
const FRESH = 60_000

/** Whether an item of a chat's feed says anything the board keeps: how its bot stands. */
export const chatFeedMatters = (item: CodeFeedItem) =>
	item._tag === "Event" && standingAfter(item.event) !== undefined

/**
 * What the board keeps of a chat's feed as it goes by: how its bot stands, kept as it is seen so its
 * row says it without opening the chat; a turn that ended has its use counted, and at rest what
 * waited for it goes, the oldest, once. Whoever reads the feed, the board keeps it.
 */
export const keepingChat =
	(board: Board, checkfu: Checkfu, told: Effect.Effect<void>) =>
	(id: string, run: string, item: CodeFeedItem) => {
		const standing = item._tag === "Event" ? standingAfter(item.event) : undefined
		if (item._tag !== "Event" || standing === undefined) {
			return Effect.void
		}
		const happened = Date.parse(item.event.at)
		/** Whether it began to work before it stopped to wait: a page that opens hears that again. */
		const isBeforeWait = () => {
			const chat = board.hosted.chat(id)
			return standing === "working" && chat?.standing === "waiting" && happened <= chat.updatedAt
		}
		return Effect.flatMap(Clock.currentTimeMillis, (at) =>
			// a page that opens replays the chat from its start: only a readable time, new now, counts
			!(happened >= at - FRESH) || isBeforeWait()
				? Effect.void
				: Effect.andThen(
						Effect.sync(() => board.hosted.stood(id, standing, at)),
						// a turn that ended has its use counted; one at work is counted when it ends
						Effect.andThen(
							standing === "working" ? Effect.void : usedBy(checkfu, board, id, run),
							// at rest, what waited for it goes, the oldest, once
							Effect.andThen(
								standing === "idle"
									? Effect.ignore(sendNext(board, checkfu, id, run, at))
									: Effect.void,
								told,
							),
						),
					),
		)
	}
