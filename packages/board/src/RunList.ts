import { Effect, Option, Schema } from "effect"

// The workspace's runs list, narrowed and read a page at a time: those going first, the oldest
// first, then the ended ones, the newest first. A filter keeps only runs that answer every part of
// it; a part left out keeps all.

/** Where a run is, or how it ended, as the list narrows by it: each run is one of these. */
export const RunStanding = Schema.Literals([
	"queued",
	"running",
	"waiting",
	"done",
	"failed",
	"stopped",
	"over_budget",
])
export type RunStanding = typeof RunStanding.Type

/** What starts a run, as the list narrows by it: the kinds a `Cause` has. */
export const RunCause = Schema.Literals([
	"manual",
	"schedule",
	"event",
	"date",
	"webhook",
	"email",
	"run",
])
export type RunCause = typeof RunCause.Type

export const RunFilter = Schema.Struct({
	automation: Schema.optional(Schema.String),
	/** any of these; none of them is the same as leaving it out */
	standings: Schema.optional(Schema.Array(RunStanding)),
	cause: Schema.optional(RunCause),
	/** started at this moment or later */
	from: Schema.optional(Schema.Int),
	/** started before this moment */
	before: Schema.optional(Schema.Int),
	/** tests of one step and dry tries: those alone, or none of them */
	tests: Schema.optional(Schema.Literals(["only", "hide"])),
	/** going, and at a step that waits for the reader's own yes */
	waitingOnMe: Schema.optional(Schema.Boolean),
})
export type RunFilter = typeof RunFilter.Type

/** How many runs an answer to a page from before the list had pages holds. */
export const RUNS_AT_ONCE = 100

/** SQL that a row must answer, with what it is asked with. */
interface Where {
	readonly sql: string
	readonly binds: ReadonlyArray<string | number>
}

/**
 * A run going that waits for this person's yes, on `automation_runs AS runs`. A run's questions are
 * all named after it (stepAskPrefix), those of its at-once branches too, which no column of the run
 * holds: so they are found by name, a range of the key ("`" is what follows "_").
 */
export const waitsForYesOf = (person: string): Where => ({
	sql: `runs.state != 'ended' AND EXISTS (SELECT 1 FROM approvals
		WHERE approvals.id > 'approval_' || runs.id || '_' AND approvals.id < 'approval_' || runs.id || '\`'
			AND approvals.state = 'asked' AND approvals."for" = ?)`,
	binds: [person],
})

/** What a filter asks of `automation_runs AS runs`, for this reader. */
export const runsWhere = (filter: RunFilter, reader: string): Where => {
	const standings = filter.standings ?? []
	const parts: ReadonlyArray<Where> = [
		...(filter.automation === undefined
			? []
			: [{ sql: "runs.automation = ?", binds: [filter.automation] }]),
		...(standings.length === 0
			? []
			: [
					{
						sql: `CASE runs.state WHEN 'ended' THEN runs.ended_how ELSE runs.state END IN (${standings.map(() => "?").join(", ")})`,
						binds: standings,
					},
				]),
		...(filter.cause === undefined
			? []
			: [{ sql: "json_extract(runs.cause, '$.kind') = ?", binds: [filter.cause] }]),
		...(filter.from === undefined ? [] : [{ sql: "runs.created_at >= ?", binds: [filter.from] }]),
		...(filter.before === undefined
			? []
			: [{ sql: "runs.created_at < ?", binds: [filter.before] }]),
		...(filter.tests === undefined
			? []
			: [
					{
						sql: `(runs.dry = 1 OR runs.only_step IS NOT NULL) = ${filter.tests === "only" ? "1" : "0"}`,
						binds: [],
					},
				]),
		...(filter.waitingOnMe === true ? [waitsForYesOf(reader)] : []),
	]
	return {
		sql: parts.length === 0 ? "1 = 1" : parts.map((part) => `(${part.sql})`).join(" AND "),
		binds: parts.flatMap((part) => part.binds),
	}
}

/**
 * The list's order as three keys that all rise: going before ended, then a run going by when it
 * was made and an ended one by how long ago it ended, then its id. So "after this row" is one
 * comparison, and a run that ends between two pages moves without hiding another.
 */
export const RUN_ORDER = {
	ended: "(runs.state = 'ended')",
	when: "CASE runs.state WHEN 'ended' THEN -COALESCE(runs.ended_at, runs.created_at) ELSE runs.created_at END",
} as const

const Cursor = Schema.fromJsonString(Schema.Tuple([Schema.Int, Schema.Int, Schema.String]))
const readCursor = Schema.decodeUnknownOption(Cursor)
export const runCursor = Schema.encodeSync(Cursor)

/** The rows after a page's cursor. One that cannot be read is no cursor: the list starts over. */
export const runsAfter = (cursor: string | undefined): Where =>
	Option.match(cursor === undefined ? Option.none() : readCursor(cursor), {
		onNone: () => ({ sql: "1 = 1", binds: [] }),
		onSome: (keys) => ({
			sql: `(${RUN_ORDER.ended}, ${RUN_ORDER.when}, runs.id) > (?, ?, ?)`,
			binds: keys,
		}),
	})

/** How many runs wait for the reader's yes. */
export const RunsWaiting = Schema.Struct({
	count: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})
