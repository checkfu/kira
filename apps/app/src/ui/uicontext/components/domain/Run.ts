import { Schema } from "effect"

// Run status: one vocabulary for runs, steps and tool calls, wherever something executes. The words a
// component shows for a status are its own; the values are these.
//
// - queued: accepted, not started
// - running: executing now
// - waiting: paused on something outside it (an approval, a question, a schedule)
// - succeeded: finished and did what it set out to
// - failed: finished with an error
// - stopped: ended early by a person or the app
// - skipped: not run (a condition was false, a branch wasn't taken)
// - refused: not allowed to run (a permission, a limit, a policy)

export const RunStatus = Schema.Literals(["queued", "running", "waiting", "succeeded", "failed", "stopped", "skipped", "refused"])
export type RunStatus = typeof RunStatus.Type

/** Still going: it may change without anyone acting. */
export const isLive = (status: RunStatus) => status === "queued" || status === "running" || status === "waiting"

/** Finished, one way or another. */
export const isSettled = (status: RunStatus) => !isLive(status)
