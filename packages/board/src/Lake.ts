import { Schema } from "effect"
import { readable } from "./Channels.ts"
import { compile } from "./Questions.ts"
import type { Answer, Question } from "./Questions.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * The history a chart counts: only the lines every member may read. Its figures are the same for all
 * who open it, and a count of the others would tell that they are there.
 */
const EVERYONES_HISTORY = `(SELECT type, field, by, kind, at FROM changes WHERE ${readable.change("changes", "''")}) AS lake_changes`

/** Asks a question of the lake; `offset` is the asker's minutes from UTC, for its days and weeks. */
export const ask = (
	sql: Sql,
	question: Question,
	now: number,
	offset = 0,
): ReadonlyArray<Answer> => {
	const { query, binds } = compile(question, now, EVERYONES_HISTORY, offset)
	return rows(
		sql,
		Schema.Struct({
			label: Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])),
			series: Schema.NullOr(Schema.String),
			value: Schema.NullOr(Schema.Finite),
			unpriced: Schema.NullOr(Schema.Int),
		}),
		query,
		...binds,
	).map((row) => ({
		...row,
		label: row.label === null ? null : String(row.label),
		unpriced: row.unpriced ?? 0,
	}))
}
