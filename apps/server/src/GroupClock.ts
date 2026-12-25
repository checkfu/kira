import type { Board as TheBoard } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { chatNotes } from "./ChatNotes.ts"
import { againAfter } from "./Backoff.ts"
import type { Checkfu } from "./Checkfu.ts"
import { groupHeard } from "./GroupHeard.ts"
import { groupTold, toldWith, TOLD_MOST } from "./ToldWith.ts"
import { notTaken } from "./CodeWaitingSend.ts"
import { faultOf } from "./HostWhy.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How long until a group whose message did not go is tried again: each next time waits twice as long. */
export const GROUP_AGAIN_AFTER = 30_000

/**
 * The clock that sends what waits in a group of bots, once all of its bots are at rest: the oldest,
 * one for each group, since the next waits for its answer. It is sent under a name of its own, which
 * the host takes once, so one whose end was never heard is sent again safely. One the host turns
 * away waits again, where its person sees it and can take it back.
 *
 * When a group was last tried, and how often it failed, is kept in memory: after a restart each is
 * due at once.
 */
export const makeGroupClock = (started: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		groupClockOf(board, Option.getOrUndefined(host), started),
	)

const groupClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "message" | "words"> | undefined,
	started: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const failures = new Map<string, { readonly at: number; readonly count: number }>()
	const dueAt = (group: string): number => {
		const failed = failures.get(group)
		return failed === undefined ? 0 : failed.at + againAfter(GROUP_AGAIN_AFTER, failed.count)
	}
	const send = (group: string, now: number) =>
		Effect.gen(function* () {
			const bot = board.botGroups.nextFor(group, now)
			const listener = bot === null ? undefined : board.botGroups.listener(group, bot)
			const person = board.botGroups.get(group)?.person
			const notes =
				listener === undefined || person === undefined
					? []
					: yield* groupHeard(board, checkfu, listener, person, now)
			const claimed = board.botGroups.claim(group, now, toldWith(notes, TOLD_MOST))
			if (claimed === undefined) {
				return
			}
			if (claimed._tag === "Start") {
				failures.delete(group)
				return yield* started
			}
			const run = board.hosted.chat(claimed.chat)?.run ?? null
			if (run === null) {
				return
			}
			const { text, once, instructions } = claimed
			const along = chatNotes(board, claimed.chat, text, now)
			yield* checkfu
				.message(
					run,
					text,
					[],
					once,
					undefined,
					undefined,
					groupTold(claimed.about, [...along.notes, ...notes]),
				)
				.pipe(
					Effect.flatMap(() =>
						Effect.sync(() => {
							failures.delete(group)
							along.told()
							board.botGroups.told(claimed.chat, instructions)
							board.botGroups.gone(group, claimed.seq)
							board.hosted.touched(claimed.chat, now)
							board.tasks.goesOn(claimed.chat, now)
						}),
					),
					Effect.andThen(started),
					Effect.catch((error) =>
						Effect.sync(() => {
							failures.set(group, {
								at: now,
								count: failedAgain(failures.get(group)?.count ?? 0, error),
							})
							if (notTaken(error)) {
								board.botGroups.turnedAway(group, claimed.seq)
							}
						}).pipe(
							Effect.andThen(
								Effect.logWarning("groups: a message that waited could not be sent", {
									group,
									...faultOf(error),
								}),
							),
						),
					),
				)
		})
	return [
		{
			name: "messages waiting in groups",
			nextDue: (now) =>
				Effect.sync(() => {
					const dues = board.botGroups.ready(now).map(dueAt)
					return dues.length === 0 ? null : Math.min(...dues)
				}),
			tend: (now) =>
				Effect.suspend(() =>
					Effect.forEach(
						board.botGroups.ready(now).filter((group) => dueAt(group) <= now),
						(group) => send(group, now),
						{ discard: true, concurrency: 4 },
					),
				),
		},
	]
}
