import type { Happening } from "./AutomationEvents.ts"
import type { CodeLife, EndedWhy } from "./CodeSessions.ts"
import type { LimitStop } from "./SpendLimits.ts"

// When a session's person is told of it. A session changes how it stands in four places (the
// host said, a machine said, a start failed, a run ended); each hands the session as it was
// and as it is to `toldOf`, and nothing else decides whether a notice is written.

/**
 * How a session stands, in the one word telling goes by: where it is in its life, with why
 * it ended, and on a machine how its agent stood when its machine last said.
 *
 * - `starting`, `not_started`: before its run or its terminal, and when it could not get one.
 * - `started`: its run on the host is there; nothing has said yet how its agent stands.
 * - `opened`: its terminal on a machine is there; its machine has not said how its agent stands.
 * - `working`, `waiting`, `idle`: how its agent stands, on the host or on a machine.
 * - `at_limit`, `no_price`: at rest on the host because it stopped it for its spending limit: it
 *   reached it, or a request had no price and nobody can say whether it did.
 * - the words of `EndedWhy`: its run on the host is over, and why. One that ended waiting on a
 *   yes that never came (`unanswered`) is told as finished: it was over at rest, as one is.
 * - `closed`: its terminal on a machine is over. A machine does not say why; one its owner asked
 *   to end is `stopped`.
 */
export const STANDS = [
	"starting",
	"not_started",
	"started",
	"opened",
	"working",
	"waiting",
	"idle",
	"at_limit",
	"no_price",
	"finished",
	"failed",
	"stopped",
	"at_budget",
	"timed_out",
	"refused",
	"closed",
] as const
export type Stand = (typeof STANDS)[number]

/** A session's life, why it ended and why its limit stopped it, as the one word telling goes by. */
export const standOf = (
	life: CodeLife,
	endedWhy: EndedWhy | null,
	limitStop: LimitStop | null = null,
): Stand => {
	switch (life._tag) {
		case "Starting": {
			return "starting"
		}
		case "NotStarted": {
			return "not_started"
		}
		case "Started": {
			return "started"
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting"
		}
		case "Idle": {
			return limitStop === null ? "idle" : limitStop === "reached" ? "at_limit" : "no_price"
		}
		// one that ended before kira kept why reads as finished: it is never told again. One that
		// ended waiting on a yes is told as one that finished: it ended at rest, as such a one does
		case "Ended": {
			return endedWhy === null || endedWhy === "unanswered" ? "finished" : endedWhy
		}
		case "Terminal": {
			return life.standing ?? "opened"
		}
		case "Closed": {
			return endedWhy === "stopped" ? "stopped" : "closed"
		}
	}
}

/**
 * What a person is told of their session:
 *
 * - `ready`: its agent came to rest after working: there is something to read.
 * - `needs_you`: its agent waits on its person.
 * - `at_limit`, `no_price`: it stopped for its spending limit, and carries on once that is put right.
 * - `finished`, `failed`, `timed_out`, `at_budget`, `refused`: it ended, and why.
 * - `closed`: its terminal on a machine closed while its agent was at work.
 * - `closed_waiting`: its terminal on a machine closed while its agent waited on its person.
 * - `not_started`: it could not get its run, or its terminal.
 */
const TOLDS = [
	"ready",
	"needs_you",
	"at_limit",
	"no_price",
	"finished",
	"failed",
	"timed_out",
	"at_budget",
	"refused",
	"closed",
	"closed_waiting",
	"not_started",
] as const
export type Told = (typeof TOLDS)[number]

/**
 * A change that tells nothing new, but makes what its person was told before untrue: one that
 * said it waits on them, when it no longer does. That is withdrawn in the same write (`stillSo`), and
 * what is left of what they were told is read.
 */
export const SETTLED = "settled"

/** What its person hears of a change: something told, what they were told settled, or nothing. */
export type Heard = Told | typeof SETTLED | null

/** Whose doing a change was: the host's word, a machine's, or the session's own person on its page. */
export type Doer = "host" | "machine" | "owner"

/** Whether it rested because it was stopped for its spending limit. */
const atLimit = (was: Stand): boolean => was === "at_limit" || was === "no_price"

/** Whether its agent was going: on the host or a machine, however it stood. */
const going = (was: Stand): boolean =>
	was === "started" ||
	was === "opened" ||
	was === "working" ||
	was === "waiting" ||
	was === "idle" ||
	atLimit(was)

/** What each way of standing tells, given how the session stood before and whose doing it was. */
type Rules = Readonly<Record<Stand, (was: Stand, by: Doer) => Heard>>

/**
 * For each way a session can come to stand, what its person is told given how it stood before;
 * null tells nobody. A way of standing added to `STANDS` has no row here until one is written,
 * and this does not compile without it.
 *
 * The rules, each once:
 * - Nobody is told of what they did themselves: a session its person stopped or ended.
 * - A rest is told once. One told it is ready is not told again when that same rest runs out
 *   its hour and the session finishes; one told it needs its person is not told again when
 *   it goes from waiting to rest.
 * - A bare terminal coming to its prompt (`opened` to `idle`) did no work: nothing to read.
 * - Whatever ends a session that was going, other than its person, is told, and why.
 * - What they were told never says what is no longer so. One told it needs them is told the
 *   end when it ends while it waits; when the wait is over by their own hand (they answered,
 *   stopped it or ended it) or one at rest is ended by them, what they were told is settled.
 *   So it is when an agent on a machine comes to rest while it waits: an ask there ends with its
 *   turn, where one on the host may still be answered at rest.
 *   What says it came to rest stays when that rest runs out, and goes once it works again (STILL_SO).
 * - One stopped for its spending limit is told that once, in the place of "ready", and it is
 *   settled when it goes on or its limit no longer stops it.
 */
const RULES: Rules = {
	starting: () => null,
	not_started: (was) => (was === "starting" ? "not_started" : null),
	started: () => null,
	opened: () => null,
	working: (was) => (was === "waiting" || atLimit(was) ? SETTLED : null),
	waiting: (was) => (going(was) && was !== "waiting" ? "needs_you" : null),
	at_limit: (was) => (going(was) && !atLimit(was) ? "at_limit" : null),
	no_price: (was) => (going(was) && !atLimit(was) ? "no_price" : null),
	idle: (was, by) =>
		atLimit(was)
			? SETTLED
			: was === "waiting"
				? by === "host"
					? null
					: SETTLED
				: by !== "owner" && (was === "started" || was === "working")
					? "ready"
					: null,
	finished: (was) =>
		was === "started" || was === "working" || was === "waiting" ? "finished" : null,
	failed: (was) => (going(was) ? "failed" : null),
	stopped: (was) => (was === "waiting" || was === "idle" || atLimit(was) ? SETTLED : null),
	at_budget: (was) => (going(was) ? "at_budget" : null),
	timed_out: (was) => (going(was) ? "timed_out" : null),
	refused: (was) => (going(was) ? "refused" : null),
	closed: (was) => (was === "working" ? "closed" : was === "waiting" ? "closed_waiting" : null),
}

/** What a session's person hears when it goes from standing one way to another; null for nothing. */
export const toldOf = (was: Stand, now: Stand, by: Doer = "host"): Heard =>
	was === now ? null : RULES[now](was, by)

/**
 * What a session's person was told that is still so, for each way it stands now: everything else it
 * told them is withdrawn as it comes to stand so. At work again, nothing is: it is no longer ready,
 * waiting, stopped at a limit or over. One that rests may still wait on a yes, and one that ended
 * at such a rest says it ended (`STANDS_NOW`). A way of standing added to `STANDS` does not compile
 * without its row.
 */
const STILL_SO: Readonly<Record<Stand, ReadonlyArray<Told>>> = {
	starting: [],
	not_started: ["not_started"],
	started: [],
	opened: [],
	working: [],
	waiting: ["needs_you"],
	idle: ["ready", "needs_you"],
	at_limit: ["at_limit", "no_price"],
	no_price: ["at_limit", "no_price"],
	finished: ["ready", "needs_you", "finished"],
	failed: ["ready", "failed"],
	stopped: ["ready"],
	at_budget: ["ready", "at_budget"],
	timed_out: ["ready", "timed_out"],
	refused: ["ready", "refused"],
	closed: ["ready", "closed", "closed_waiting"],
}

/**
 * What its person was told that is still so once a session goes from standing one way to another. One
 * they settled by their own hand, or whose limit no longer stops it, waits on them no more either.
 */
export const stillSo = (was: Stand, now: Stand, by: Doer = "host"): ReadonlyArray<Told> =>
	toldOf(was, now, by) === SETTLED
		? STILL_SO[now].filter((told) => told === "ready")
		: STILL_SO[now]

/** The ways of standing in which a session is over. */
const OVER: ReadonlySet<Stand> = new Set([
	"finished",
	"failed",
	"stopped",
	"at_budget",
	"timed_out",
	"refused",
	"closed",
])
/** The ways in which it did not do what it was asked: one that never began is one of them. */
const FAILED: ReadonlySet<Stand> = new Set([
	"not_started",
	"failed",
	"at_budget",
	"timed_out",
	"refused",
])

/**
 * What happens to a session, for automations, when it goes from standing one way to another. It
 * does not depend on whose doing it was: one its person stopped has ended too.
 */
export const happensOf = (was: Stand, now: Stand): ReadonlyArray<Happening> => {
	if (was === now || OVER.has(was)) {
		return []
	}
	const rested = now === "idle" && (was === "started" || was === "working")
	return [
		...(now === "waiting" ? (["asked"] as const) : []),
		...(rested ? (["rested"] as const) : []),
		...(OVER.has(now) ? (["ended"] as const) : []),
		...(FAILED.has(now) ? (["failed"] as const) : []),
	]
}

/** A sentence for each thing a person is told. */
type ToldWords = Readonly<Record<Told, string>>

/** What is said, in the words Code's list says how a session stands. */
export const TOLD_WORDS: ToldWords = {
	ready: "Ready for you: it came to rest, with something to read.",
	needs_you: "Needs you: it waits on your answer.",
	at_limit: "Stopped at its spending limit. Raise the limit to carry on.",
	no_price:
		"Stopped: a request had no price, so its spending limit can't be checked. Remove the limit to carry on.",
	finished: "Finished.",
	failed: "Failed: it stopped running on the agent service before it finished.",
	timed_out: "Timed out.",
	at_budget: "Out of budget.",
	refused: "Refused.",
	closed: "Ended: its terminal closed while it was working.",
	closed_waiting: "Ended: its terminal closed while it waited on you.",
	not_started: "Didn't start.",
}

/** What its person is told once a session that was to go on after its plan's limit did not (Board.ts). */
export const RESUME_MISSED =
	"It did not go on after its plan's limit: its computer was away for an hour after that. Write to it to go on."

/** What the owner of a machine is told while a session there can't start without them (CodeSetup.ts). */
export const SETUP_NEEDS = {
	asks: (machine: string) =>
		`Needs you: allow its project's setup on ${machine} with bun connector setup there.`,
	failed: (machine: string) =>
		`Its project's setup script failed on ${machine}, so the agent did not start.`,
} as const

/**
 * What a notice that a session came to rest says once the session has ended, and once its person
 * looked it over: how it stands now, in place of "Ready for you". One that rested waiting on a yes
 * says it ended too, in place of "Needs you". Read from the session, never stored.
 */
export const STANDS_NOW = { ended: "Ended.", reviewed: "Reviewed." } as const
