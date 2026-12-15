import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Which of a table's rows changed since a page last read them, from the history every change
// leaves. A page that holds thousands of rows asks this and reads those rows alone, not all of
// them again.

/** The most lines of history one answer looks through: past it, reading the table is no dearer. */
export const LINES_LOOKED_AT = 500
/** The most rows one answer brings: a page's worth. */
export const ROWS_MOVED_AT_MOST = 200

const Line = Schema.Struct({ type: Schema.String, record: Schema.String, field: Schema.String })

/** The place of the last change in history. */
export const markOf = (sql: Sql): number =>
	rows(
		sql,
		Schema.Struct({ mark: Schema.Int }),
		"SELECT COALESCE(MAX(seq), 0) AS mark FROM changes",
	)[0]?.mark ?? 0

/** The rows touched since, or that the whole table has to be read: more moved than is worth telling. */
export type Touched =
	| { readonly _tag: "Whole" }
	| {
			readonly _tag: "Rows"
			readonly ids: ReadonlyArray<string>
			/** whether one came or went, so how many there are may have changed */
			readonly placed: boolean
	  }

const WHOLE: Touched = { _tag: "Whole" }
/** What changes inside a row that stays where it is. */
const IN_PLACE: ReadonlySet<string> = new Set(["cells", "assignee"])

/**
 * The rows of a table touched since a mark. A row that links to a record is touched when that
 * record is: the row shows its title. A change of the table's columns touches every row.
 */
export const touchedSince = (
	sql: Sql,
	table: { readonly id: string; readonly links: boolean },
	since: number,
): Touched => {
	// a mark from past the end is of another history: a board put back from a backup
	if (since > markOf(sql)) {
		return WHOLE
	}
	const lines = rows(
		sql,
		Line,
		"SELECT type, record, field FROM changes WHERE seq > ? ORDER BY seq LIMIT ?",
		since,
		LINES_LOOKED_AT + 1,
	)
	const recolumned = lines.some(
		(line) =>
			line.type === "table" && line.field === "fields" && (line.record === table.id || table.links),
	)
	if (lines.length > LINES_LOOKED_AT || recolumned) {
		return WHOLE
	}
	const own = rows(
		sql,
		Schema.Struct({ id: Schema.String }),
		"SELECT id FROM data_rows WHERE table_id = ? AND id IN (SELECT value FROM json_each(?))",
		table.id,
		JSON.stringify(lines.filter((line) => line.type === "row").map((line) => line.record)),
	).map((row) => row.id)
	const linking =
		table.links && lines.length > 0
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`SELECT DISTINCT r.id AS id
					FROM data_rows AS r, json_each(CASE WHEN json_valid(r.cells) THEN r.cells ELSE '{}' END) AS cell
					WHERE r.table_id = ? AND cell.type = 'object'
						AND json_extract(cell.value, '$.type') || ' ' || json_extract(cell.value, '$.id')
							IN (SELECT value FROM json_each(?))`,
					table.id,
					JSON.stringify(lines.map((line) => `${line.type} ${line.record}`)),
				).map((row) => row.id)
			: []
	const ids = [...new Set([...own, ...linking])]
	const here = new Set(ids)
	return ids.length > ROWS_MOVED_AT_MOST
		? WHOLE
		: {
				_tag: "Rows",
				ids,
				placed: lines.some(
					(line) => line.type === "row" && here.has(line.record) && !IN_PLACE.has(line.field),
				),
			}
}
