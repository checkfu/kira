import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What a busy automation leaves behind, kept from growing for ever. Its newest runs stay whole,
// however old. Past those, a run loses what its steps gave back, and later its row, which goes into
// the totals the charts read (automation_totals). A row something else still needs stays: one that
// cost money, that changed something kira can say or undo, or that a run still going goes back to.

/** The newest runs of an automation, never touched. */
export const RUNS_WHOLE = 500
const DAY = 24 * 60 * 60_000
/** How long past its end a run's steps are kept, once it is not among the newest. */
export const STEPS_FOR = 30 * DAY
/** How long its row is. */
export const ROWS_FOR = 90 * DAY
/** The most runs one pass takes of each kind. */
export const TIDIED_AT_ONCE = 500
const MORE_IN = 60_000

/** Every zone's days begin on a quarter of an hour: totals by it add up to anyone's day. */
const QUARTER = 15 * 60_000

const DUE = "automation_history_due"

/** Runs past their automation's newest, ended before the time bound, that none still going needs. */
const PAST = `FROM automations JOIN automation_runs AS run ON run.automation = automations.id
		AND run.number <= automations.runs - ${RUNS_WHOLE}
	WHERE run.state = 'ended' AND run.ended_at < ?
		AND NOT EXISTS (SELECT 1 FROM automation_runs AS going
			WHERE going.state IN ('queued', 'running', 'waiting')
				AND (json_extract(going.had_from, '$.of') = run.id
					OR json_extract(run.cause, '$.run') = going.id))
		AND NOT EXISTS (SELECT 1 FROM host_runs_to_stop AS held WHERE held.run = run.id)`

const Found = Schema.Struct({ id: Schema.String })

export const makeRunHistory = (sql: Sql) => {
	const past = (more: string, before: number) =>
		rows(sql, Found, `SELECT run.id ${PAST} ${more} LIMIT ?`, before, TIDIED_AT_ONCE)
	return {
		/** When the next pass is due; null while no automation has run more often than is kept whole. */
		nextDue: (now: number): number | null => {
			const due = rows(
				sql,
				Schema.Struct({ due: Schema.NullOr(Schema.String) }),
				`SELECT (SELECT value FROM settings WHERE name = ?) AS due
				WHERE EXISTS (SELECT 1 FROM automations WHERE runs > ${RUNS_WHOLE})`,
				DUE,
			)[0]
			return due === undefined ? null : due.due === null ? now : Number(due.due)
		},
		/** One pass, TIDIED_AT_ONCE runs of each kind at most: once a day, or sooner while there are more. */
		tend: (now: number): void =>
			sql.atomically(() => {
				// the agent service keeps the steps of the runs it ran, for as long as it does
				const steps = past(
					"AND run.steps_kept = 1 AND run.started_at IS NOT NULL AND run.checkfu_run IS NULL",
					now - STEPS_FOR,
				)
				const stepless = JSON.stringify(steps.map(({ id }) => id))
				sql.run(
					"DELETE FROM automation_step_outputs WHERE run IN (SELECT value FROM json_each(?))",
					stepless,
				)
				sql.run(
					"UPDATE automation_runs SET steps_kept = 0 WHERE id IN (SELECT value FROM json_each(?))",
					stepless,
				)
				const gone = past(
					`AND run.spent = 0
					AND NOT EXISTS (SELECT 1 FROM automation_run_spends AS spend WHERE spend.run = run.id)
					AND NOT EXISTS (SELECT 1 FROM changes WHERE changes.via_run = run.id)`,
					now - ROWS_FOR,
				)
				const rowless = JSON.stringify(gone.map(({ id }) => id))
				// counted as lake_runs counts them: a try or a test of one step is no run of it
				sql.run(
					`INSERT INTO automation_totals (automation, state, quarter, runs, timed, took)
					SELECT automation, CASE WHEN filtered_at IS NOT NULL THEN 'filtered' ELSE ended_how END,
						COALESCE(started_at, created_at) / ${QUARTER} * ${QUARTER}, COUNT(*),
						COUNT(started_at), COALESCE(SUM(ended_at - started_at), 0)
					FROM automation_runs
					WHERE id IN (SELECT value FROM json_each(?)) AND dry = 0 AND only_step IS NULL
					GROUP BY 1, 2, 3
					ON CONFLICT (automation, state, quarter) DO UPDATE SET
						runs = runs + excluded.runs, timed = timed + excluded.timed, took = took + excluded.took`,
					rowless,
				)
				sql.run("DELETE FROM automation_runs WHERE id IN (SELECT value FROM json_each(?))", rowless)
				const more = steps.length === TIDIED_AT_ONCE || gone.length === TIDIED_AT_ONCE
				sql.run(
					"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
					DUE,
					String(now + (more ? MORE_IN : DAY)),
				)
			}),
	}
}
