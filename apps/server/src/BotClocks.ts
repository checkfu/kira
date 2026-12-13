import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import type { Clock } from "./Scheduler.ts"

/** How often a chat a task started is asked after, until its bot has answered. */
export const ASK_EVERY = 30_000
/** How long a task's chat is waited for before its person hears that it said nothing. */
export const GIVE_UP_AFTER = 30 * 60_000

/**
 * The clocks of bots that live in Kira: one that starts each task's chat when its time comes,
 * and one that asks the host after those chats until each bot has answered, then tells its
 * person in their inbox. `started` runs after chats were started: the server starts their runs
 * as it does any chat's. With no host, there is nothing to start or ask after.
 */
export const makeBotClocks = (
	board: Board,
	checkfu: Pick<Checkfu, "latest"> | undefined,
	started: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tasks: Clock = {
		name: "bot tasks",
		nextDue: () => Effect.sync(() => board.tasks.nextDue()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.tasks.due(now)),
				(chats) => (chats.length === 0 ? Effect.void : started),
			),
	}
	const heard: Clock = {
		name: "bot answers",
		nextDue: (now) => Effect.sync(() => (board.tasks.listening() ? now + ASK_EVERY : null)),
		tend: (now) =>
			Effect.forEach(
				board.tasks.unheard(),
				(chat) =>
					checkfu.latest(chat.run).pipe(
						Effect.tap((turn) =>
							Effect.sync(() => {
								// idle before it said anything: its run may not have begun its turn yet
								const early =
									turn.turn === "ready" &&
									turn.said === null &&
									now - chat.startedAt < ASK_EVERY * 4
								if (turn.turn !== "working" && !early) {
									board.tasks.told(chat.chat, turn.said, now)
								} else if (now - chat.startedAt > GIVE_UP_AFTER) {
									board.tasks.told(chat.chat, null, now)
								}
							}),
						),
						// a host that can't be reached is asked again next time, until it has waited too long
						Effect.catch(() =>
							Effect.sync(() => {
								if (now - chat.startedAt > GIVE_UP_AFTER) {
									board.tasks.told(chat.chat, null, now)
								}
							}),
						),
					),
				{ discard: true, concurrency: 4 },
			).pipe(Effect.andThen(started)),
	}
	return [tasks, heard]
}
