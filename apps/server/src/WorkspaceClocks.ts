import type { Board as TheBoard } from "@kira/board/Board"
import { WINDOW } from "@kira/board/Errors"
import { Clock, Effect, Option } from "effect"
import { makeLocalRunner } from "./AutomationLocalRunner.ts"
import type { AutomationRunner } from "./AutomationRunner.ts"
import { makeBotBudgetClock } from "./BotBudgetClock.ts"
import { makeBotClocks } from "./BotClocks.ts"
import type { Checkfu } from "./Checkfu.ts"
import { makeCodeDeadlines } from "./CodeDeadlines.ts"
import { makeCodeStandings } from "./CodeStandings.ts"
import { makeGroupClock } from "./GroupClock.ts"
import { makeLimitClock } from "./LimitClock.ts"
import { makePullClock } from "./PullClock.ts"
import { makeScheduler } from "./Scheduler.ts"
import { Board, Host, Pulse } from "./Services.ts"
import type { Clock as Timed } from "./Scheduler.ts"

// Everything a workspace does on time, on the object's one alarm: each clock, and the scheduler
// that sets the alarm to the earliest of them. It is apart from the object so that a test can ring
// the alarm and see what comes of it: a clock left out of the list here never runs, and nothing
// else would say so.

/** What is used of the object's storage: its alarm, and when the errors clock next runs. */
export interface ClockStorage {
	readonly getAlarm: () => Promise<number | null>
	readonly setAlarm: (at: number) => Promise<void>
	readonly deleteAlarm: () => Promise<void>
	readonly get: (key: string) => Promise<number | undefined>
	readonly put: (key: string, at: number) => Promise<void>
	readonly delete: (key: string) => Promise<boolean>
}

/** Just after the ten minutes now in ends, so its counts are whole. */
const afterWindow = (now: number) => Math.floor(now / WINDOW) * WINDOW + WINDOW + 5000

/** ERRORS_DUE: where the object's storage keeps when the errors clock next runs. */
const ERRORS_DUE = "clock:errors"

/** What the clocks are given besides the services they read (the board, the pulse, the host where there is one). */
export interface WorkspaceClocksGiven {
	readonly storage: ClockStorage
	/** automations' runs on the agent service: sent, started and followed while any is going */
	readonly runner: AutomationRunner
	/** deletes what is kept in Kira's bucket under a key: whether it is gone */
	readonly erase: (key: string) => Effect.Effect<boolean>
	/** tells the pages, and tends what a change may have left to do */
	readonly settle: Effect.Effect<void>
	/** the earliest wake the alarm's other user holds */
	readonly other: Effect.Effect<number | null>
}

/**
 * Every clock of the workspace and the scheduler that holds them, made from the board, the host (none,
 * and what runs on it has no clock) and the pulse that tells open pages, as the services give them.
 */
export const makeWorkspaceClocks = (given: WorkspaceClocksGiven) =>
	Effect.gen(function* () {
		const board = yield* Board
		const checkfu = Option.getOrUndefined(yield* Effect.serviceOption(Host))
		const { tell } = yield* Pulse
		// the clocks that read their own services, one at a time, as they move off parameters
		const made = [
			...(yield* makeBotClocks(given.settle)),
			...(yield* makeCodeDeadlines(given.settle)),
			...(yield* makeCodeStandings(given.settle)),
			...(yield* makePullClock(given.settle)),
			...(yield* makeBotBudgetClock(given.settle)),
			...(yield* makeLimitClock(given.settle)),
			...(yield* makeGroupClock(given.settle)),
		]
		return clocksOf({ ...given, board, checkfu, tell, made })
	})

const clocksOf = ({
	board,
	storage,
	checkfu,
	runner,
	erase,
	tell,
	settle,
	other,
	made,
}: WorkspaceClocksGiven & {
	readonly board: TheBoard
	readonly checkfu: Checkfu | undefined
	/** clocks already made from the services */
	readonly made: ReadonlyArray<Timed>
	/** tells every open page the pulse, if it moved */
	readonly tell: Effect.Effect<void>
}) => {
	const errorsDue = Effect.promise(() => storage.get(ERRORS_DUE))
	/**
	 * The errors clock, every ten minutes while any error group stands: spikes are marked
	 * and filed, and old counts and samples go. Nothing wakes it while none does.
	 */
	const errorsClock: Timed = {
		name: "errors",
		// with groups standing and no time kept (an object armed before the scheduler), now
		nextDue: (now) => Effect.map(errorsDue, (due) => due ?? (board.errors.any() ? now : null)),
		tend: (now) =>
			Effect.gen(function* () {
				const tended = board.errors.tend(now)
				if (tended.failed > 0) {
					yield* Effect.logError("errors: spiked groups could not be filed", {
						groups: tended.failed,
					})
				}
				yield* tell
				yield* board.errors.any()
					? Effect.promise(() => storage.put(ERRORS_DUE, afterWindow(now)))
					: Effect.promise(() => storage.delete(ERRORS_DUE))
			}),
	}
	/** Automations on a schedule: each slot as it comes, the latest one only after a sleep. */
	const schedulesClock: Timed = {
		name: "schedules",
		nextDue: () => Effect.sync(() => board.automations.nextScheduled()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.automations.tendSchedules(now)),
				tell,
			),
	}
	/** Automations by a record's date: each record's moment as it comes, once a minute at most. */
	const datesClock: Timed = {
		name: "dates",
		nextDue: (now) => Effect.sync(() => board.automations.nextDate(now)),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.automations.tendDates(now)),
				tell,
			),
	}
	/** A bot's asks for a yes that nobody answers: each told once it has waited long enough. */
	const waitingClock: Timed = {
		name: "asks waiting",
		nextDue: (now) => Effect.sync(() => board.automations.nextWaiting(now)),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.automations.tendWaiting(now)),
				tell,
			),
	}
	/** Queues: asked at most once a minute after a change they name, each new match once. */
	const queuesClock: Timed = {
		name: "queues",
		nextDue: () => Effect.sync(() => board.automations.nextQueue()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.automations.tendQueues(now)),
				tell,
			),
	}
	/** The built-in rules for issues nobody touches: once a day, or sooner while there are more. */
	const staleClock: Timed = {
		name: "stale issues",
		nextDue: (now) => Effect.sync(() => board.stale.nextDue(now)),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.stale.tend(now)),
				tell,
			),
	}
	/** Issues nearly past the time a rule gives them, or past it: told of as each comes. */
	const slaClock: Timed = {
		name: "SLAs",
		nextDue: () => Effect.sync(() => board.slas.nextDue()),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => board.slas.tend(now)),
				tell,
			),
	}
	/**
	 * Files given to a session that will not take them any more: removed a day later, from where they
	 * are kept too. A host or a bucket that does not answer leaves them, and the clock is tried again;
	 * with no host set up none was ever on one.
	 */
	const startFilesClock: Timed = {
		name: "files given to sessions before they began",
		nextDue: () => Effect.sync(() => board.code.nextHeldDue()),
		tend: (now) =>
			Effect.gen(function* () {
				for (const { file, kept } of board.code.staleHeldFiles(now)) {
					// one that could not be dropped stays, to be tried again with the next ring
					const dropped =
						kept === "kira"
							? erase(file)
							: checkfu === undefined
								? Effect.succeed(true)
								: checkfu.dropFile(file).pipe(
										Effect.as(true),
										Effect.orElseSucceed(() => false),
									)
					if (yield* dropped) {
						board.code.forgetHeld(file)
					}
				}
			}),
	}
	const runsClock: Timed = {
		name: "automation runs",
		nextDue: (now) => Effect.sync(() => runner.nextDue(now)),
		tend: () => Effect.andThen(runner.pass, tell),
	}
	/** Runs of flows that need no agent service: Kira's own, with or without one. */
	const local = makeLocalRunner(board)
	const localClock: Timed = {
		name: "local automation runs",
		nextDue: (now) => Effect.sync(() => local.nextDue(now)),
		tend: () => Effect.andThen(local.pass, tell),
	}
	// the one alarm: whichever clock is due first sets it
	const scheduler = makeScheduler(
		{
			get: Effect.promise(() => storage.getAlarm()),
			set: (at) => Effect.promise(() => storage.setAlarm(at)),
			clear: Effect.promise(() => storage.deleteAlarm()),
		},
		[
			errorsClock,
			schedulesClock,
			datesClock,
			waitingClock,
			queuesClock,
			staleClock,
			slaClock,
			startFilesClock,
			runsClock,
			localClock,
			...made,
		],
		other,
	)
	/** Errors came in: the clock runs after this window, unless it is due already. */
	const wakeForErrors = Effect.gen(function* () {
		if ((yield* errorsDue) === undefined) {
			const now = yield* Clock.currentTimeMillis
			yield* Effect.promise(() => storage.put(ERRORS_DUE, afterWindow(now)))
		}
		yield* scheduler.wake
	})
	return { scheduler, wakeForErrors }
}
