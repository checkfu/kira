import type { Board as TheBoard } from "@kira/board/Board"
import { monthOf } from "@kira/board/BotBudgets"
import type { KeptBudget, UntoldBudget } from "@kira/board/BotBudgets"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { againAfter, TOLD_AFTER } from "./Backoff.ts"
import { isGone } from "./CodeRuns.ts"
import { faultOf } from "./HostWhy.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { failedAgain } from "./HostAway.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How many budgets one ring tells, drops and reads, of each. */
const BUDGETS_A_RING = 10
/** How many conversations are read to find the ones to send to: more than a pass sends to, so ones that cannot be sent to do not hold the rest back. */
const CHATS_LOOKED_AT = 200
/** How long until a budget the host did not take, drop or read is asked about again: after the first failure; each next waits twice as long, to an hour. */
export const BUDGET_AGAIN_AFTER = 60_000
/** How long until a conversation with something to send, whose bot was not at rest, is asked about again. */
export const SEND_AGAIN_AFTER = 5000
/** What an ask that failed counts for at least: more than a minute until the next. */
const SEND_FAILED_LEAST = 5

/** The host has the budget no more, or archived it, which nothing puts right: it is made again. */
const isOver = (error: CheckfuError) => isGone(error) || error.status === 409

/**
 * The clock that keeps bots' monthly limits on the agent service, which is what holds a bot to one. A
 * limit is a field of the bot, made and undone as any other; this carries it there, whether or not the
 * service could be reached at that moment. It also reads what is spent once a turn of the bot's has
 * ended, and its person is told when that nears the limit, or reaches it (Board.ts). While a bot is
 * stopped the clock rings as the month turns, when what waited for the bot can start; and while the
 * service holds one to less for its pictures, when it is told the whole limit again.
 *
 * A second clock keeps the word given to who wrote to a bot at its limit: a thread that named it is
 * answered once; what was held in a conversation goes once the bot may go on, one a turn; and as a
 * month begins, whoever something still waits for is told, and none of it starts by itself.
 *
 * When a limit was last told is kept in memory: after a restart each untold one is due at once.
 */
export const makeBotBudgetClock = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		botBudgetClockOf(board, Option.getOrUndefined(host), told),
	)

const botBudgetClockOf = (
	board: TheBoard,
	checkfu:
		| Pick<Checkfu, "setBudget" | "readBudget" | "dropBudget" | "latest" | "message">
		| undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tried = new Map<string, number>()
	/** how many times in a row a bot's limit could not be told, taken away or read */
	const failures = new Map<string, number>()
	const dueAt = (agent: string): number => {
		const last = tried.get(agent)
		return last === undefined ? 0 : last + againAfter(BUDGET_AGAIN_AFTER, failures.get(agent) ?? 1)
	}
	/** Another failure: logged, counted, and said in words to the bot's person at the fifth. */
	const failed = (what: string, agent: string, bot: string, error: CheckfuError, now: number) =>
		Effect.andThen(
			Effect.logWarning(`bots: a monthly limit could not be ${what}`, { bot, ...faultOf(error) }),
			Effect.sync(() => {
				const before = failures.get(agent) ?? 0
				const count = failedAgain(before, error)
				failures.set(agent, count)
				const found = board.hosted.get(bot)
				if (count === TOLD_AFTER && count > before && found !== undefined) {
					board.notices.fromBotLimit(
						{
							person: found.owner,
							bot,
							said: `kira could not ${what} ${found.name}'s monthly limit on the agent service after ${TOLD_AFTER} tries, so the service may not hold it to one. It tries again every hour; changing the limit starts it afresh.`,
							key: `limit_unsent:${agent}:${now}`,
						},
						now,
					)
					// a notice writes no change line: open pages read the inbox again only when the pulse moves
					board.beat()
				}
			}),
		)
	const settled = (agent: string) => {
		tried.delete(agent)
		failures.delete(agent)
	}
	const tell = (each: UntoldBudget, now: number) => {
		tried.set(each.agent, now)
		return checkfu.setBudget(each).pipe(
			Effect.flatMap((said) =>
				Effect.sync(() => {
					settled(each.agent)
					board.botBudgets.kept(each, { ...said, less: each.less }, now)
				}),
			),
			Effect.catch((error) =>
				each.budget !== null && isOver(error)
					? // the host has the budget no more: it is made again, at the next ring
						Effect.sync(() => {
							settled(each.agent)
							board.botBudgets.dropped(each, now)
						})
					: failed("told", each.agent, each.bot, error, now),
			),
		)
	}
	const drop = ({ agent, bot, budget }: KeptBudget, now: number) => {
		tried.set(agent, now)
		const gone = Effect.sync(() => {
			settled(agent)
			board.botBudgets.dropped({ agent, bot }, now)
		})
		return checkfu.dropBudget(budget).pipe(
			Effect.andThen(gone),
			Effect.catch((error) =>
				isOver(error) ? gone : failed("taken away", agent, bot, error, now),
			),
		)
	}
	const read = (each: KeptBudget, now: number) =>
		checkfu.readBudget(each.budget).pipe(
			Effect.map((said) => {
				failures.delete(each.agent)
				return said.over
					? board.botBudgets.dropped(each, now)
					: board.botBudgets.kept(each, said, now)
			}),
			Effect.catch((error) =>
				isGone(error)
					? Effect.sync(() => board.botBudgets.dropped(each, now))
					: Effect.andThen(
							Effect.sync(() =>
								board.botBudgets.lookAgain(
									each.agent,
									now +
										againAfter(
											BUDGET_AGAIN_AFTER,
											failedAgain(failures.get(each.agent) ?? 0, error),
										),
								),
							),
							failed("read", each.agent, each.bot, error, now),
						),
			),
		)
	/** the month whose beginning was told of */
	let leftTold = 0
	/** when each conversation was last asked about to send, and in how many tries in a row it was not sent to */
	const sendTried = new Map<string, { readonly at: number; readonly failures: number }>()
	const sendDueAt = (chat: string): number => {
		const tried = sendTried.get(chat)
		return tried === undefined ? 0 : tried.at + againAfter(SEND_AGAIN_AFTER, tried.failures)
	}
	/** The conversations a pass sends to: those due, the least recently tried first. */
	const sendable = (now: number) =>
		board.codeWaiting
			.chatsToSend(CHATS_LOOKED_AT)
			.filter(({ chat }) => sendDueAt(chat) <= now)
			.toSorted(
				(one, other) => (sendTried.get(one.chat)?.at ?? 0) - (sendTried.get(other.chat)?.at ?? 0),
			)
			.slice(0, BUDGETS_A_RING)
	/** The oldest message of a chat goes if its bot is at rest by the host's word; the next, when that turn ends. */
	const send = ({ chat, run }: { readonly chat: string; readonly run: string }, now: number) =>
		checkfu.latest(run).pipe(
			Effect.flatMap((turn) =>
				turn.turn === "ready" && !turn.asks
					? sendNext(board, checkfu, chat, run, now)
					: Effect.succeed(turn.turn === "working" ? ("sent" as const) : ("none" as const)),
			),
			Effect.flatMap((sending) =>
				Effect.sync(() => {
					if (sending === "sent") {
						sendTried.delete(chat)
						board.tasks.goesOn(chat, now)
					} else {
						sendTried.set(chat, { at: now, failures: (sendTried.get(chat)?.failures ?? 0) + 1 })
					}
				}),
			),
			Effect.catch((error) =>
				Effect.andThen(
					Effect.sync(() =>
						sendTried.set(chat, {
							at: now,
							// with nobody there to ask, a few seconds on is too soon
							failures: Math.max(
								SEND_FAILED_LEAST,
								failedAgain(sendTried.get(chat)?.failures ?? 0, error),
							),
						}),
					),
					Effect.logWarning("bots: what waited could not be sent", { chat, ...faultOf(error) }),
				),
			),
		)
	const { untold, unwanted, toLook, nextLook, anyStopped, anyLess } = board.botBudgets
	return [
		{
			name: "bots' monthly limits",
			nextDue: (now) =>
				Effect.sync(() => {
					const look = nextLook()
					const due = [
						...untold(now, BUDGETS_A_RING).map(({ agent }) => dueAt(agent)),
						...unwanted(BUDGETS_A_RING).map(({ agent }) => dueAt(agent)),
						...(look === null ? [] : [look]),
						...(anyStopped(now) || anyLess() ? [monthOf(now).to] : []),
					]
					return due.length === 0 ? null : Math.min(...due)
				}),
			tend: (now) =>
				Effect.suspend(() => {
					const work = [
						...untold(now, BUDGETS_A_RING)
							.filter(({ agent }) => dueAt(agent) <= now)
							.map((each) => tell(each, now)),
						...unwanted(BUDGETS_A_RING)
							.filter(({ agent }) => dueAt(agent) <= now)
							.map((each) => drop(each, now)),
						...toLook(now, BUDGETS_A_RING).map((each) => read(each, now)),
					]
					return work.length === 0
						? Effect.void
						: Effect.forEach(work, (each) => each, { discard: true, concurrency: 4 }).pipe(
								Effect.andThen(told),
							)
				}),
		},
		{
			name: "what waited for bots at their limits",
			nextDue: (now) =>
				Effect.sync(() => {
					const due = [
						...(board.botMentions.heldUntold(1).length > 0 ? [0] : []),
						...(leftTold !== monthOf(now).from && board.botBudgets.leftOver(now) ? [0] : []),
						...board.codeWaiting.chatsToSend(CHATS_LOOKED_AT).map(({ chat }) => sendDueAt(chat)),
					]
					return due.length === 0 ? null : Math.min(...due)
				}),
			tend: (now) =>
				Effect.suspend(() => {
					board.botBudgets.answerHeld(now, BUDGETS_A_RING)
					if (leftTold !== monthOf(now).from) {
						leftTold = monthOf(now).from
						board.botBudgets.tellLeftOver(now)
					}
					const chats = sendable(now)
					// what is no longer to be sent to is forgotten, with its tries
					const listed = new Set(
						board.codeWaiting.chatsToSend(CHATS_LOOKED_AT).map(({ chat }) => chat),
					)
					for (const chat of sendTried.keys()) {
						if (!listed.has(chat)) {
							sendTried.delete(chat)
						}
					}
					return Effect.forEach(chats, (each) => send(each, now), {
						discard: true,
						concurrency: 4,
					}).pipe(Effect.andThen(told))
				}),
		},
	]
}
