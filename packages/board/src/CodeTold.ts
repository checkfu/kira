import type { CodeLife, EndedWhy } from "./CodeSessions.ts"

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
 * - the words of `EndedWhy`: its run on the host is over, and why.
 * - `closed`: its terminal on a machine is over. A machine does not say why.
 */
export const STANDS = [
	"starting",
	"not_started",
	"started",
	"opened",
	"working",
	"waiting",
	"idle",
	"finished",
	"failed",
	"stopped",
	"at_budget",
	"timed_out",
	"refused",
	"closed",
] as const
export type Stand = (typeof STANDS)[number]

/** A session's life and why it ended, as the one word telling goes by. */
export const standOf = (life: CodeLife, endedWhy: EndedWhy | null): Stand => {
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
			return "idle"
		}
		// one that ended before Kira kept why reads as finished: it is never told again
		case "Ended": {
			return endedWhy ?? "finished"
		}
		case "Terminal": {
			return life.standing ?? "opened"
		}
		case "Closed": {
			return "closed"
		}
	}
}

/**
 * What a person is told of their session:
 *
 * - `ready`: its agent came to rest after working: there is something to read.
 * - `needs_you`: its agent waits on its person.
 * - `finished`, `failed`, `timed_out`, `at_budget`, `refused`: it ended, and why.
 * - `closed`: its terminal on a machine closed while its agent was at work.
 * - `not_started`: it could not get its run, or its terminal.
 */
export const TOLDS = [
	"ready",
	"needs_you",
	"finished",
	"failed",
	"timed_out",
	"at_budget",
	"refused",
	"closed",
	"not_started",
] as const
export type Told = (typeof TOLDS)[number]

/** Whose doing a change was: the host's or a machine's word, or the session's own person on its page. */
export type Doer = "host" | "owner"

/** Whether its agent was going: on the host or a machine, however it stood. */
const going = (was: Stand): boolean =>
	was === "started" || was === "opened" || was === "working" || was === "waiting" || was === "idle"

/** What each way of standing tells, given how the session stood before and whose doing it was. */
type Rules = Readonly<Record<Stand, (was: Stand, by: Doer) => Told | null>>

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
 */
const RULES: Rules = {
	starting: () => null,
	not_started: (was) => (was === "starting" ? "not_started" : null),
	started: () => null,
	opened: () => null,
	working: () => null,
	waiting: (was) => (going(was) && was !== "waiting" ? "needs_you" : null),
	idle: (was, by) => (by === "host" && (was === "started" || was === "working") ? "ready" : null),
	finished: (was) =>
		was === "started" || was === "working" || was === "waiting" ? "finished" : null,
	failed: (was) => (going(was) ? "failed" : null),
	stopped: () => null,
	at_budget: (was) => (going(was) ? "at_budget" : null),
	timed_out: (was) => (going(was) ? "timed_out" : null),
	refused: (was) => (going(was) ? "refused" : null),
	closed: (was) => (was === "working" ? "closed" : null),
}

/** What a session's person is told when it goes from standing one way to another; null for nothing. */
export const toldOf = (was: Stand, now: Stand, by: Doer = "host"): Told | null =>
	was === now ? null : RULES[now](was, by)

/** A sentence for each thing a person is told. */
export type ToldWords = Readonly<Record<Told, string>>

/** What is said, in the words Code's list says how a session stands. */
export const TOLD_WORDS: ToldWords = {
	ready: "Ready for you: it stopped working and waits for what you say next.",
	needs_you: "Needs you: it waits on your answer.",
	finished: "Finished.",
	failed: "Failed: it stopped running on the host before it finished.",
	timed_out: "Timed out.",
	at_budget: "Out of budget.",
	refused: "Refused.",
	closed: "Ended: its terminal closed while it was working.",
	not_started: "Didn't start.",
}
