import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * A workspace as one value: every row of every table. Taking one and
 * restoring it into an empty database gives the same workspace, so this is
 * the backup, the way to move a workspace, and how one made by an older
 * version of Kira is brought in.
 *
 * Search words are not in it: the database rebuilds them as rows go in.
 */
const TABLES = [
	"settings",
	"counters",
	"people",
	"agents",
	"projects",
	"issues",
	"machines",
	"code_sessions",
	"channels",
	"messages",
	"links",
	"updates",
	"stars",
	"views",
	"files",
	"contacts",
	"emoji",
	"attachments",
	"follows",
	"person_settings",
	"session_reviews",
	"session_marks",
	"docs",
	"doc_versions",
	"design_pages",
	"design_layers",
	"design_heads",
	"imports",
	"read_marks",
	"notices",
	"notice_causes",
	"agent_mentions",
	"changes",
] as const

const Cell = Schema.Union([Schema.String, Schema.Finite, Schema.Null])
const Row = Schema.Record(Schema.String, Cell)
export const Backup = Schema.Struct({
	version: Schema.Literal(1),
	tables: Schema.Record(Schema.String, Schema.Array(Row)),
})
export type Backup = typeof Backup.Type

const Column = Schema.Struct({ name: Schema.String })
/** A table's own columns: not the ones the database works out. */
const columnsOf = (sql: Sql, table: string) =>
	rows(sql, Column, "SELECT name FROM pragma_table_xinfo(?) WHERE hidden = 0", table).map(
		(column) => column.name,
	)

export const backup = (sql: Sql): Backup =>
	sql.atomically(() => ({
		version: 1,
		tables: Object.fromEntries(
			TABLES.map((table) => [
				table,
				rows(
					sql,
					Row,
					`SELECT ${columnsOf(sql, table)
						.map((column) => `"${column}"`)
						.join(", ")} FROM ${table}`,
				),
			]),
		),
	}))

/** Puts a backup into a workspace that holds nothing yet. All of it goes in, or none. */
export const restore = (sql: Sql, from: Backup): void =>
	sql.atomically(() => {
		for (const table of TABLES) {
			if (any(sql, `SELECT 1 FROM ${table} LIMIT 1`)) {
				throw refusal(
					"IdTaken",
					"This workspace already holds something. Restore into an empty one.",
				)
			}
		}
		for (const table of TABLES) {
			const columns = columnsOf(sql, table)
			for (const row of from.tables[table] ?? []) {
				const given = Object.keys(row)
				if (given.some((column) => !columns.includes(column))) {
					throw refusal("BadInput", `The backup's ${table} has a column this version doesn't.`)
				}
				sql.run(
					`INSERT INTO ${table} (${given.map((column) => `"${column}"`).join(", ")}) VALUES (${given.map(() => "?").join(", ")})`,
					...given.map((column) => row[column] ?? null),
				)
			}
		}
	})
