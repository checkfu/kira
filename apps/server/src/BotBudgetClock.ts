import type { Board } from "@kira/board/Board"
import { monthOf } from "@kira/board/BotBudgets"
import type { KeptBudget, UntoldBudget } from "@kira/board/BotBudgets"
import * as Effect from "effect/Effect"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import { faultOf } from "./HostWhy.ts"
import type { Clock } from "./Scheduler.ts"

/** How many budgets one ring tells, drops and reads, of each. */
export const BUDGETS_A_RING = 10
/** How long until a budget the host did not take, drop or read is asked about again. */
export const BUDGET_AGAIN_AFTER = 60_000

const failed = (what: string, bot: string, error: CheckfuError) =>
	Effect.logWarning(`bots: a monthly limit could not be ${what}`, { bot, ...faultOf(error) })

/** The host has the budget no more, or archived it, which nothing puts right: it is made again. */
const isOver = (error: CheckfuError) => isGone(error) || error.status === 409

/**
 * The clock that keeps bots' monthly limits on the agent service, which is what holds a bot to one. A
 * limit is a field of the bot, made and undone as any other; this carries it there, whether or not the
 * service could be reached at that moment. It also reads what is spent once a turn of the bot's has
 * ended, and its person is told when that nears the limit, or reaches it (Board.ts). While a bot is
 * stopped the clock rings as the month turns, when what waited for the bot can start.
 *
 * When a limit was last told is kept in memory: after a restart each untold one is due at once.
 */
export const makeBotBudgetClock = (
	board: Board,
	checkfu: Pick<Checkfu, "setBudget" | "readBudget" | "dropBudget"> | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const tried = new Map<string, number>()
	const dueAt = (agent: string): number => {
		const last = tried.get(agent)
		return last === undefined ? 0 : last + BUDGET_AGAIN_AFTER
	}
	const tell = (each: UntoldBudget, now: number) => {
		tried.set(each.agent, now)
		return checkfu.setBudget(each).pipe(
			Effect.flatMap((said) =>
				Effect.sync(() => {
					tried.delete(each.agent)
					board.botBudgets.kept(each, said, now)
				}),
			),
			Effect.catch((error) =>
				each.budget !== null && isOver(error)
					? // the host has the budget no more: it is made again, at the next ring
						Effect.sync(() => {
							tried.delete(each.agent)
							board.botBudgets.dropped(each.agent)
						})
					: failed("told", each.bot, error),
			),
		)
	}
	const drop = ({ agent, bot, budget }: KeptBudget, now: number) => {
		tried.set(agent, now)
		const gone = Effect.sync(() => {
			tried.delete(agent)
			board.botBudgets.dropped(agent)
		})
		return checkfu.dropBudget(budget).pipe(
			Effect.andThen(gone),
			Effect.catch((error) => (isOver(error) ? gone : failed("taken away", bot, error))),
		)
	}
	const read = (each: KeptBudget, now: number) =>
		checkfu.readBudget(each.budget).pipe(
			Effect.map((said) =>
				said.over ? board.botBudgets.dropped(each.agent) : board.botBudgets.kept(each, said, now),
			),
			Effect.catch((error) =>
				isGone(error)
					? Effect.sync(() => board.botBudgets.dropped(each.agent))
					: Effect.andThen(
							Effect.sync(() => board.botBudgets.lookAgain(each.agent, now + BUDGET_AGAIN_AFTER)),
							failed("read", each.bot, error),
						),
			),
		)
	const { untold, unwanted, toLook, nextLook, anyStopped } = board.botBudgets
	return [
		{
			name: "bots' monthly limits",
			nextDue: (now) =>
				Effect.sync(() => {
					const look = nextLook()
					const due = [
						...untold(BUDGETS_A_RING).map(({ agent }) => dueAt(agent)),
						...unwanted(BUDGETS_A_RING).map(({ agent }) => dueAt(agent)),
						...(look === null ? [] : [look]),
						...(anyStopped(now) ? [monthOf(now).to] : []),
					]
					return due.length === 0 ? null : Math.min(...due)
				}),
			tend: (now) =>
				Effect.suspend(() => {
					const work = [
						...untold(BUDGETS_A_RING)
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
	]
}
