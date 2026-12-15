import { Schema } from "effect"
import { Tone } from "../variants.ts"
import { Actor } from "./Actor.ts"
import { Amount } from "./Format.ts"
import { Outcome } from "./Outcome.ts"

// Run status: one vocabulary for runs, steps and tool calls, wherever something executes. The words a
// component shows for a status are its own; the values are these.
//
// - queued: accepted, not started
// - running: executing now
// - waiting: paused on something outside it (an approval, a question, a schedule)
// - held: ended without running, its command kept for a person's approval: it runs once approved
// - succeeded: finished and did what it set out to
// - failed: finished with an error
// - stopped: ended early by a person or the app
// - skipped: not run (a condition was false, a branch wasn't taken)
// - refused: not allowed to run (a permission, a limit, a policy)

export const RunStatus = /* @__PURE__ */ Schema.Literals([
	"queued",
	"running",
	"waiting",
	"held",
	"succeeded",
	"failed",
	"stopped",
	"skipped",
	"refused",
])
export type RunStatus = typeof RunStatus.Type

/** Still going: it may change without anyone acting. */
export const isLive = (status: RunStatus) =>
	status === "queued" || status === "running" || status === "waiting"

/** Finished, one way or another. */
export const isSettled = (status: RunStatus) => !isLive(status)

// ---------------------------------------------------------------------------
// Runs: one execution and its steps, as run history lists them
// ---------------------------------------------------------------------------

export const RunAction = /* @__PURE__ */ Schema.Literals([
	"replay",
	"replayFromStart",
	"replayFromStep",
	"stop",
	"delete",
])
export type RunAction = typeof RunAction.Type

export const RunSummary = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** what ran: "Morning digest", "New lead → CRM" */
	title: Schema.String,
	status: RunStatus,
	/** the product's word for the status: "Needs action", "Halted", "Errored" */
	statusLabel: Schema.optional(Schema.String),
	/** the badge's tone when the label overrides the status, such as a succeeded run shown as Degraded */
	statusTone: Schema.optional(Tone),
	/** why it failed, was skipped or stopped: "Rate limit exceeded", "Stopped by Ada" */
	reason: Schema.optional(Schema.String),
	/** what started it: "Schedule", "Webhook", "Mentioned in #support" */
	trigger: Schema.optional(Schema.String),
	/** who asked, when an agent ran for someone */
	onBehalfOf: Schema.optional(Actor),
	/** the run that started this one, when another workflow called it: "Escalate urgent tickets › 5. Call a workflow" */
	startedBy: Schema.optional(Schema.Struct({ label: Schema.String, href: Schema.String })),
	/** ISO 8601 */
	startedAt: Schema.String,
	durationMs: Schema.optional(Schema.Number),
	cost: Schema.optional(Amount),
	/** the version it ran: "v12" */
	version: Schema.optional(Schema.String),
	/** a test run, labelled as such */
	test: Schema.optional(Schema.Boolean),
	replayCount: Schema.optional(Schema.Number),
	/** rows with the same group sit under one heading, in the order they first appear: "Version 12" */
	group: Schema.optional(Schema.String),
	/** the run's own page (its session, task or chat turn); otherwise the row emits RequestedOpen */
	href: Schema.optional(Schema.String),
	/** replaying it repeats outward actions (messages, writes, charges): a person confirms */
	sideEffects: Schema.optional(Schema.Boolean),
	/** what this person may do to this run */
	can: Schema.Array(RunAction),
	/** the app's answer to the last request on this run; a refusal shows its reason */
	outcome: Schema.optional(Outcome),
})
export type RunSummary = typeof RunSummary.Type

export const RunStep = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	status: RunStatus,
	/** it didn't run again: it succeeded with an earlier run's result */
	reused: Schema.optional(Schema.Boolean),
	/** why it failed, was refused or skipped; the link opens the setting that would allow it */
	reason: Schema.optional(Schema.String),
	reasonHref: Schema.optional(Schema.String),
	/** why it happened and what usually fixes it, in plain words: "The CRM allows 100 requests a minute; this import sent 340." */
	why: Schema.optional(Schema.String),
	durationMs: Schema.optional(Schema.Number),
	cost: Schema.optional(Amount),
	/** already formatted, often JSON */
	input: Schema.optional(Schema.String),
	output: Schema.optional(Schema.String),
	/** what would fix a failed step, as a button: "Reconnect the account", "Open the step" */
	fix: Schema.optional(Schema.Struct({ label: Schema.String })),
	/** the standing approval a step that changes something ran under: "Tariq Hassan’s yes from Nov 30" */
	ranUnder: Schema.optional(Schema.String),
	/** the run this step started, as another workflow's: "Page the on-call · Succeeded" */
	started: Schema.optional(Schema.Struct({ label: Schema.String, href: Schema.String })),
})
export type RunStep = typeof RunStep.Type

// ---------------------------------------------------------------------------
// Runs over time: what a history of runs did, day by day
// ---------------------------------------------------------------------------

/** One day of runs: how many ran, how they ended, and what they cost. Tests aren't counted. */
export const RunDay = /* @__PURE__ */ Schema.Struct({
	/** YYYY-MM-DD, in UTC */
	day: Schema.String,
	runs: Schema.Number,
	succeeded: Schema.Number,
	failed: Schema.Number,
	/** the runs' cost added up, in their unit: tasks, credits */
	cost: Schema.Number,
})
export type RunDay = typeof RunDay.Type

const DAY_MS = 86_400_000

/**
 * The `days` days ending on `now`'s day, oldest first, empty days included. Tests aren't counted:
 * they cost nothing and aren't the automation doing its job. A refused run counts as failed.
 */
export const runsByDay = (
	runs: ReadonlyArray<Pick<RunSummary, "status" | "startedAt" | "test" | "cost">>,
	now: string,
	days = 30,
): ReadonlyArray<RunDay> => {
	const end = Date.parse(`${now.slice(0, 10)}T00:00:00Z`)
	const series = Array.from({ length: days }, (_, i): RunDay => ({
		day: new Date(end - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10),
		runs: 0,
		succeeded: 0,
		failed: 0,
		cost: 0,
	}))
	const at = new Map(series.map((d, i) => [d.day, i]))
	for (const run of runs) {
		const i =
			run.test === true ? undefined : at.get(new Date(run.startedAt).toISOString().slice(0, 10))
		if (i === undefined) {
			continue
		}
		const d = series[i]!
		series[i] = {
			...d,
			runs: d.runs + 1,
			succeeded: d.succeeded + (run.status === "succeeded" ? 1 : 0),
			failed: d.failed + (run.status === "failed" || run.status === "refused" ? 1 : 0),
			cost: d.cost + (run.cost?.value ?? 0),
		}
	}
	return series
}

/** The days added up, with the share of finished runs that succeeded (null before any). */
export const runTotals = (days: ReadonlyArray<RunDay>) => {
	const t = days.reduce(
		(a, d) => ({
			runs: a.runs + d.runs,
			succeeded: a.succeeded + d.succeeded,
			failed: a.failed + d.failed,
			cost: a.cost + d.cost,
		}),
		{ runs: 0, succeeded: 0, failed: 0, cost: 0 },
	)
	return {
		...t,
		successRate: t.succeeded + t.failed === 0 ? null : t.succeeded / (t.succeeded + t.failed),
	}
}
