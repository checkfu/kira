import type { Board as TheBoard } from "@kira/board/Board"
import { Clock, Effect, Option } from "effect"
import { makeLocalRunner } from "./AutomationLocalRunner.ts"
import type { AutomationRunner } from "./AutomationRunner.ts"
import { makeBotBudgetClock } from "./BotBudgetClock.ts"
import { makeBotClocks } from "./BotClocks.ts"
import { makeBotReviewing } from "./BotReviewing.ts"
import type { Checkfu } from "./Checkfu.ts"
import { makeCodeDeadlines } from "./CodeDeadlines.ts"
import { makeCodeLateStarts } from "./CodeLateStarts.ts"
import { makeCodeStandings } from "./CodeStandings.ts"
import { makeCostClock } from "./CostClock.ts"
import { makeGroupClock } from "./GroupClock.ts"
import { InRing } from "./HostAway.ts"
import { makeLearningClock } from "./LearningClock.ts"
import { makeChatRestClock } from "./ChatRestClock.ts"
import { makeLimitClock } from "./LimitClock.ts"
import { makeScheduler, NothingDone } from "./Scheduler.ts"
import { Board, Host, Pulse } from "./Services.ts"
import type { Alarm, Clock as Timed } from "./Scheduler.ts"
import { makeWordsClock } from "./WordsClock.ts"

// Everything a workspace does on time, on the object's one alarm: each clock, and the scheduler
// that sets the alarm to the earliest of them. It is apart from the object so that a test can ring
// the alarm and see what comes of it: a clock left out of the list here never runs, and nothing
// else would say so.

/** What is used of the object's storage: when the errors clock next runs. */
export interface ClockStorage {
	readonly get: (key: string) => Promise<number | undefined>
	readonly put: (key: string, at: number) => Promise<void>
	readonly delete: (key: string) => Promise<boolean>
}

/** Just after the ten minutes now in ends, so its counts are whole. */

/** What the clocks are given besides the services they read (the board, the pulse, the host where there is one). */
interface WorkspaceClocksGiven {
	readonly storage: ClockStorage
	/** the object's one alarm, as the scheduler sets it */
	readonly alarm: Alarm
	/** automations' runs on the agent service: sent, started and followed while any is going */
	readonly runner: AutomationRunner
	/** deletes what is kept in kira's bucket under a key: whether it is gone */
	readonly erase: (key: string) => Effect.Effect<boolean>
	/** leaves a backup of the workspace every day */
	readonly backups: Timed
	/** keeps every file in both buckets */
	readonly files: Timed
	/** what a pass of notices to devices left unsent */
	readonly pushes: Timed
	/** what the workspace's app on GitHub does on time */
	readonly gitHub: ReadonlyArray<Timed>
	/** has the pictures made that bots asked for */
	readonly pictures: Timed
	/** ends the lines to machines that may not be open any more */
	readonly machines: Timed
	/** has done what bots asked of their person's computer, and lets go of what it answered */
	readonly machineActs: Timed
	/** has sessions on machines go on once their plan's limit is over, where their person asked */
	readonly resumes: Timed
	/** has the small pictures of designs drawn */
	readonly thumbs: Timed
	/** tells the pages, and tends what a change may have left to do */
	readonly settle: Effect.Effect<void>
	/** runs work behind the ring that is too slow for the other clocks to wait for */
	readonly later: (work: Effect.Effect<void>) => Effect.Effect<void>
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
		const reviewing = yield* makeBotReviewing(given.later, tell)
		const made = [
			...(yield* makeBotClocks(given.settle, reviewing)),
			...reviewing.clocks,
			...(yield* makeCodeDeadlines(given.settle)),
			...(yield* makeCodeStandings(given.settle)),
			...(yield* makeCodeLateStarts(given.settle)),
			...(yield* makeBotBudgetClock(given.settle)),
			...(yield* makeCostClock(given.settle)),
			...(yield* makeLimitClock(given.settle)),
			...(yield* makeChatRestClock(given.settle)),
			...(yield* makeGroupClock(given.settle)),
			...(yield* makeWordsClock),
			...(yield* makeLearningClock(given.later, tell)),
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
	alarm,
	backups,
	files,
	pushes,
	gitHub,
	pictures,
	machines,
	machineActs,
	resumes,
	thumbs,
	made,
}: Omit<WorkspaceClocksGiven, "later"> & {
	readonly board: TheBoard
	readonly checkfu: Checkfu | undefined
	/** clocks already made from the services */
	readonly made: ReadonlyArray<Timed>
	/** tells every open page the pulse, if it moved */
	readonly tell: Effect.Effect<void>
}) => {
	/** Automations on a schedule: each slot as it comes, the latest one only after a sleep. */
	const schedulesClock: Timed = {
		name: "schedules",
		nextDue: () =>
			Effect.map(Clock.currentTimeMillis, (now) => board.automations.nextScheduled(now)),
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
	/** What busy automations' old runs leave behind: once a day, or sooner while there is more. */
	const historyClock: Timed = {
		name: "automations' old runs",
		nextDue: (now) => Effect.sync(() => board.automations.history.nextDue(now)),
		tend: (now) => Effect.sync(() => board.automations.history.tend(now)),
	}
	/** The copies of docs that public links showed their guests: gone as each link ends. */
	const linksClock: Timed = {
		name: "ended public links",
		nextDue: () => Effect.sync(() => board.publicLinks.nextDue()),
		tend: (now) => Effect.sync(() => board.publicLinks.tend(now)),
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
				const stale = board.code.staleHeldFiles(now)
				let dropped = 0
				for (const { file, kept } of stale) {
					// one that could not be dropped stays, to be tried again with the next ring
					const drop =
						kept === "kira"
							? erase(file)
							: checkfu === undefined
								? Effect.succeed(true)
								: checkfu.dropFile(file).pipe(
										Effect.as(true),
										Effect.orElseSucceed(() => false),
									)
					if (yield* drop) {
						board.code.forgetHeld(file)
						dropped += 1
					}
				}
				if (stale.length > 0 && dropped === 0) {
					return yield* new NothingDone({ why: "no file could be deleted" })
				}
			}),
	}
	const runsClock: Timed = {
		name: "automation runs",
		nextDue: (now) => Effect.sync(() => runner.nextDue(now)),
		tend: () => Effect.andThen(runner.pass, tell),
	}
	/** Runs of flows that need no agent service: kira's own, with or without one. */
	const local = makeLocalRunner(board)
	const localClock: Timed = {
		name: "local automation runs",
		nextDue: (now) => Effect.sync(() => local.nextDue(now)),
		tend: () => Effect.andThen(local.pass, tell),
	}
	// the one alarm: whichever clock is due first sets it
	const scheduler = makeScheduler(
		alarm,
		[
			schedulesClock,
			datesClock,
			waitingClock,
			queuesClock,
			staleClock,
			historyClock,
			linksClock,
			slaClock,
			startFilesClock,
			runsClock,
			localClock,
			backups,
			files,
			pushes,
			...gitHub,
			pictures,
			machines,
			machineActs,
			resumes,
			thumbs,
			...made,
		].map((clock) => ({
			...clock,
			tend: (now: number) => Effect.provideService(clock.tend(now), InRing, true),
		})),
	)
	return { scheduler }
}
