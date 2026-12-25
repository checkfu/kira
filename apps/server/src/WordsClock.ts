import type { Board as TheBoard } from "@kira/board/Board"
import type { SaidDue } from "@kira/board/Said"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { againAfter } from "./Backoff.ts"
import type { Checkfu } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How many conversations one ring reads. */
export const WORDS_A_RING = 5
/** How long until a conversation the agent service would not read out is tried again: each next time twice as long. */
export const WORDS_AGAIN_AFTER = 60_000

/**
 * The clock that keeps what was said in conversations, for search: each once its agent comes to
 * rest, and those from before any were kept, the newest first. A hosted one's words are read from
 * the agent service, one on a person's machine from what it said to the board. One the service no
 * longer has keeps what was kept of it.
 *
 * When one was last refused, and how often, is kept in memory: after a restart each is due at once.
 */
export const makeWordsClock = Effect.map(
	Effect.all([Board, Effect.serviceOption(Host)]),
	([board, host]): ReadonlyArray<Clock> => [wordsClockOf(board, Option.getOrUndefined(host))],
)

export const wordsClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "wordsSaid"> | undefined,
): Clock => {
	const failures = new Map<string, { readonly at: number; readonly count: number }>()
	const waitsUntil = (session: string): number => {
		const failed = failures.get(session)
		return failed === undefined ? 0 : failed.at + againAfter(WORDS_AGAIN_AFTER, failed.count)
	}
	const due = () => board.said.due(WORDS_A_RING + failures.size, checkfu !== undefined)
	const wordsOf = (conversation: SaidDue): ReturnType<Checkfu["wordsSaid"]> =>
		conversation.run === "" || checkfu === undefined
			? Effect.sync(() => board.said.onMachine(conversation))
			: checkfu.wordsSaid(conversation.run, conversation.after).pipe(
					Effect.catchIf(
						(error) => error._tag === "CheckfuError" && error.status === 404,
						() => Effect.succeed([]),
					),
				)
	return {
		name: "words said",
		nextDue: (now) =>
			Effect.sync(() => {
				const times = due().map(({ session }) => Math.max(now, waitsUntil(session)))
				return times.length === 0 ? null : Math.min(...times)
			}),
		tend: (now) =>
			Effect.forEach(
				due()
					.filter(({ session }) => waitsUntil(session) <= now)
					.slice(0, WORDS_A_RING),
				(conversation) =>
					wordsOf(conversation).pipe(
						Effect.flatMap((events) =>
							Effect.sync(() => {
								board.said.keep(conversation, events)
								failures.delete(conversation.session)
							}),
						),
						Effect.catch((error) => {
							failures.set(conversation.session, {
								at: now,
								count: failedAgain(failures.get(conversation.session)?.count ?? 0, error),
							})
							return Effect.logWarning("Search: what was said in a conversation was not read", {
								session: conversation.session,
								...faultOf(error),
							})
						}),
					),
				{ discard: true },
			),
	}
}
