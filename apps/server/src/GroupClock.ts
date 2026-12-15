import type { Board as TheBoard } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { againAfter } from "./Backoff.ts"
import type { Checkfu } from "./Checkfu.ts"
import { notTaken } from "./CodeWaitingSend.ts"
import { faultOf } from "./HostWhy.ts"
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
	checkfu: Pick<Checkfu, "message"> | undefined,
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
		Effect.suspend(() => {
			const claimed = board.botGroups.claim(group, now)
			if (claimed === undefined) {
				return Effect.void
			}
			if (claimed._tag === "Start") {
				failures.delete(group)
				return started
			}
			const run = board.hosted.chat(claimed.chat)?.run ?? null
			if (run === null) {
				return Effect.void
			}
			return checkfu.message(run, claimed.text, [], claimed.once).pipe(
				Effect.flatMap(() =>
					Effect.sync(() => {
						failures.delete(group)
						board.botGroups.gone(group, claimed.seq)
						board.hosted.touched(claimed.chat, now)
						board.hosted.stood(claimed.chat, "working", now)
					}),
				),
				Effect.andThen(started),
				Effect.catch((error) =>
					Effect.sync(() => {
						failures.set(group, { at: now, count: (failures.get(group)?.count ?? 0) + 1 })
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
