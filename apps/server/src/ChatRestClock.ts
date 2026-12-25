import type { UntoldLink } from "@kira/board/BotChatChannels"
import { chatRestsWords, monthOf } from "@kira/board/BotBudgets"
import type { Board as TheBoard } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { againAfter, TOLD_AFTER } from "./Backoff.ts"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import { faultOf } from "./HostWhy.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How many links one ring tells the host of. */
const LINKS_A_RING = 20
/** How long until a link the host was not told of is told again: after the first failure; each next waits twice as long. */
export const REST_AGAIN_AFTER = 60_000

/**
 * The clock that rests chat app links. A linked chat app is heard by the agent service, not by kira, so
 * a bot that is paused, or at its monthly limit, would go on answering there. While it is either, its
 * links hear nobody; once it is neither they hear their person again, with nothing to link anew. What
 * is due is worked out from how the bot stands and what the service was last told, so it converges
 * after a failure, a restart, or a bot paused and resumed while the service was being told.
 *
 * When one was last tried is kept in memory: after a restart each is due at once.
 */
export const makeChatRestClock = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		chatRestClockOf(board, Option.getOrUndefined(host), told),
	)

const chatRestClockOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "hearing"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tried = new Map<string, { readonly at: number; readonly failures: number }>()
	const dueAt = ({ id }: UntoldLink): number => {
		const last = tried.get(id)
		return last === undefined ? 0 : last.at + againAfter(REST_AGAIN_AFTER, last.failures)
	}
	/** A teammate's chat app falls silent at a limit its bot's person alone was told of: said to them, until it is read again. */
	const saysWhy = ({ id, bot, person }: UntoldLink, now: number): void => {
		const at = board.botBudgets.atLimit(bot, person, now)
		if (at !== null && at.raiser !== null) {
			board.notices.fromBotLink(
				{
					person,
					bot,
					link: id,
					said: chatRestsWords(at),
					key: `chat_rests:${id}:${monthOf(now).from}:${at.limit}`,
				},
				now,
			)
			// a notice writes no change line: open pages read the inbox again only when the pulse moves
			board.beat()
		}
	}
	const failed = (link: UntoldLink, error: CheckfuError, now: number): void => {
		const before = tried.get(link.id)?.failures ?? 0
		const failures = failedAgain(before, error)
		tried.set(link.id, { at: now, failures })
		const found = board.hosted.get(link.bot)
		if (failures === TOLD_AFTER && failures > before && found !== undefined) {
			board.notices.fromBotLink(
				{
					person: link.person,
					bot: link.bot,
					link: link.id,
					said:
						link.rests === null
							? `kira could not have ${found.name} read your chat app again after ${TOLD_AFTER} tries. It tries again every hour; taking your link away and linking again works too.`
							: `kira could not stop ${found.name} reading your chat app after ${TOLD_AFTER} tries, so it may still answer there. It tries again every hour; taking your link away stops it too.`,
					key: `chat_rest_unsent:${link.id}:${now}`,
				},
				now,
			)
			board.beat()
		}
	}
	const tell = (link: UntoldLink, now: number) =>
		checkfu.hearing(link.id, link.rests === null ? link.sender : null).pipe(
			Effect.andThen(
				Effect.sync(() => {
					tried.delete(link.id)
					board.chatChannels.told(link.id, link.rests !== null)
					board.notices.botLinkPast(link.id)
					if (link.rests === "limit") {
						saysWhy(link, now)
					}
				}),
			),
			Effect.catch((error) =>
				isGone(error)
					? // taken away on the service: there is nothing left to hear anyone
						Effect.sync(() => {
							tried.delete(link.id)
							board.chatChannels.revoked(link.id, now)
							board.notices.botLinkPast(link.id)
						})
					: Effect.andThen(
							Effect.logWarning("bots: a chat app link could not be rested or let go on", {
								channel: link.id,
								rests: link.rests,
								...faultOf(error),
							}),
							Effect.sync(() => failed(link, error, now)),
						),
			),
		)
	return [
		{
			name: "chat apps of bots that rest",
			nextDue: (now) =>
				Effect.sync(() => {
					const untold = board.chatChannels.untold(now, LINKS_A_RING)
					return untold.length === 0 ? null : Math.min(...untold.map(dueAt))
				}),
			tend: (now) =>
				Effect.suspend(() => {
					const due = board.chatChannels
						.untold(now, LINKS_A_RING)
						.filter((each) => dueAt(each) <= now)
					return due.length === 0
						? Effect.void
						: Effect.forEach(due, (each) => tell(each, now), {
								discard: true,
								concurrency: 4,
							}).pipe(Effect.andThen(told))
				}),
		},
	]
}
