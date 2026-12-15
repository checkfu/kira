import { Schema } from "effect"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What each step of a run Kira runs itself took in and gave back (automation_step_outputs): one
// row for each visit of a step. The run reads its own way forward from these rows alone, so a
// restart of the workspace loses nothing, and the trace reads them as it reads a host's steps.

/** The most one step's output keeps: more is cut, and says so. */
export const OUTPUT_MOST = 20_000

const Row = Schema.Struct({
	step: Schema.String,
	visit: Schema.Int,
	output: Schema.NullOr(Schema.String),
	failed: Flag,
	startedAt: Schema.Int,
	finishedAt: Schema.NullOr(Schema.Int),
})

/** One visit of a step: what it gave back, when, and whether it failed; open while it waits. */
export interface StepOutput {
	readonly step: string
	readonly visit: number
	/** its output as JSON text, or null; cut at OUTPUT_MOST */
	readonly output: string | null
	readonly failed: boolean
	readonly startedAt: number
	readonly finishedAt: number | null
}

const OUT = `step, visit, output, failed, started_at AS startedAt, finished_at AS finishedAt`

/** An output as text, cut where it is too long, and saying so rather than holding a broken JSON. */
export const kept = (output: unknown): string | null => {
	if (output === undefined) {
		return null
	}
	const text = JSON.stringify(output)
	return text.length <= OUTPUT_MOST
		? text
		: JSON.stringify({ cut: true, text: text.slice(0, OUTPUT_MOST - 100) })
}

export const makeStepOutputs = (sql: Sql) => {
	const read = (run: string, step?: string): ReadonlyArray<StepOutput> =>
		rows(
			sql,
			Row,
			`SELECT ${OUT} FROM automation_step_outputs WHERE run = ? ${step === undefined ? "" : "AND step = ?"}
			ORDER BY started_at, rowid`,
			...(step === undefined ? [run] : [run, step]),
		).map((each) => ({ ...each, failed: each.failed === 1 }))
	return {
		/** Every visit of a run, in the order they began. */
		list: (run: string): ReadonlyArray<StepOutput> => read(run),
		/** A step's visit begins: told twice, it begins once. */
		begin: (run: string, step: string, visit: number, at: number, output?: unknown): void =>
			sql.run(
				`INSERT OR IGNORE INTO automation_step_outputs (run, step, visit, output, started_at)
				VALUES (?, ?, ?, ?, ?)`,
				run,
				step,
				visit,
				kept(output),
				at,
			),
		/** What an open visit waits for: kept in its output until it is over. */
		hold: (run: string, step: string, visit: number, output: unknown): void =>
			sql.run(
				`UPDATE automation_step_outputs SET output = ?
				WHERE run = ? AND step = ? AND visit = ? AND finished_at IS NULL`,
				kept(output),
				run,
				step,
				visit,
			),
		/** A visit is over, with what it gave back; told twice, it ends once. */
		finish: (
			run: string,
			step: string,
			visit: number,
			at: number,
			output: unknown,
			failed: boolean,
		): void =>
			sql.run(
				`UPDATE automation_step_outputs SET output = ?, failed = ?, finished_at = ?
				WHERE run = ? AND step = ? AND visit = ? AND finished_at IS NULL`,
				kept(output),
				failed ? 1 : 0,
				at,
				run,
				step,
				visit,
			),
		/** A run's earliest visit with no end: the step it waits at, with what it waits for. */
		open: (run: string): StepOutput | undefined =>
			rows(
				sql,
				Row,
				`SELECT ${OUT} FROM automation_step_outputs WHERE run = ? AND finished_at IS NULL
				ORDER BY started_at, rowid LIMIT 1`,
				run,
			)
				.map((each) => ({ ...each, failed: each.failed === 1 }))
				.at(0),
	}
}
export type StepOutputs = ReturnType<typeof makeStepOutputs>
