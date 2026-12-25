import { Schema } from "effect"

// How many of an automation's runs go at once, how many triggers may wait for theirs, and what
// becomes of one that comes while it is busy. A version that says nothing of it runs one at a time,
// twenty wait, and a schedule's slot that comes while a run goes or waits to start is skipped: after an
// hour without the agent service one run of it is left to start, not one for each slot.

/** How many runs of one automation may go at once, at most. */
export const AT_ONCE_MOST = 5
/** How many triggers may wait for their run at once, unless its version says more; the rest are dropped. */
export const WAITING_MOST = 20
/** The most a version may let wait. */
export const QUEUE_MOST = 500

/**
 * What becomes of a trigger that comes while as many runs go or wait as may go at once:
 * - queue: it waits its turn, a schedule's slot too;
 * - skip: no run of it starts, and that is no news;
 * - drop: no run of it starts, and the person it runs as is told.
 */
export const WhenBusy = Schema.Literals(["queue", "skip", "drop"])
export type WhenBusy = typeof WhenBusy.Type

/** The fields a definition says it with, each left out for the usual. Their descriptions are a bot's to read. */
export const PACE_FIELDS = {
	concurrency: Schema.optional(
		Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: AT_ONCE_MOST })).annotate({
			description:
				"How many of its runs go at once. Leave it out, unless asked, for one at a time.",
		}),
	),
	queueMost: Schema.optional(
		Schema.Int.check(Schema.isBetween({ minimum: WAITING_MOST, maximum: QUEUE_MOST })).annotate({
			description: `How many triggers may wait for their run; the rest are dropped. Leave it out, unless asked, for ${WAITING_MOST}.`,
		}),
	),
	whenBusy: Schema.optional(
		WhenBusy.annotate({
			description:
				"What becomes of a trigger that comes while as many runs go or wait as may go at once: queue (it waits), skip, or drop (skipped, and its person is told). Leave it out, unless asked: it waits, and a schedule's time is skipped.",
		}),
	),
} as const

interface Paced {
	readonly concurrency?: number | undefined
	readonly queueMost?: number | undefined
	readonly whenBusy?: WhenBusy | undefined
}

export const atOnceOf = (definition: Paced): number => definition.concurrency ?? 1
export const queueMostOf = (definition: Paced): number => definition.queueMost ?? WAITING_MOST

/** A trigger as it comes, for `arriving`. */
export interface Arrival {
	/** its cause's kind */
	readonly cause: string
	/** the kind of trigger its version starts by */
	readonly starts: string
	/** a person asked for it: a run made again, a retry, a try or a test */
	readonly asked: boolean
	readonly going: number
	readonly waiting: number
}

/**
 * What becomes of a trigger by how busy its automation is: let in to start or to wait, skipped, or
 * dropped. Only a trigger that comes by itself is turned away for that: a run a person asks for, and
 * one another run waits on, always get their turn. So does a queue's record, which is looked at
 * once and would never be worked.
 */
export const arriving = (definition: Paced, at: Arrival): "in" | "skip" | "drop" => {
	if (at.asked || at.cause === "manual" || at.cause === "run" || at.starts === "queue") {
		return "in"
	}
	const atOnce = atOnceOf(definition)
	switch (definition.whenBusy) {
		case "queue":
			return "in"
		case "skip":
		case "drop":
			return at.going + at.waiting >= atOnce ? definition.whenBusy : "in"
		case undefined:
			return at.cause === "schedule" && at.going + at.waiting >= atOnce ? "skip" : "in"
	}
}

/**
 * SQL that a queued `automation_runs AS run` of `automations` answers when it may start: fewer are
 * going, or wait before it, than its live version lets go at once. A dry run also waits for every
 * dry run before it to end: the host holds one dry graph of an automation, the one being tried.
 * The states are named, never "not ended", so it reads the runs not over by their index and none of
 * the thousands that are; the + keeps it from the index on numbers, which would read them all.
 */
export const ROOM = `(SELECT COUNT(*) FROM automation_runs AS ahead
		WHERE ahead.automation = run.automation
			AND ahead.state IN ('running', 'waiting', 'queued')
			AND (ahead.state != 'queued' OR ahead.number < run.number))
		< COALESCE((SELECT json_extract(paced.definition, '$.concurrency') FROM automation_versions AS paced
			WHERE paced.automation = run.automation AND paced.number = automations.live), 1)
	AND (run.dry = 0 OR NOT EXISTS (SELECT 1 FROM automation_runs AS tried
		WHERE tried.automation = run.automation AND tried.dry = 1 AND +tried.number < run.number
			AND tried.state IN ('running', 'waiting', 'queued')))`
