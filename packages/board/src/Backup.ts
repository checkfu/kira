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
 * The index a search reads is not in it: the database rebuilds it as rows go in, from each
 * doc's title, text and words.
 */
export const TABLES = [
	"settings",
	"counters",
	"people",
	"bots",
	"projects",
	"issues",
	"machines",
	"code_sessions",
	"channels",
	"channel_mutes",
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
	"suggestions",
	"suggestion_hunks",
	"design_pages",
	"design_layers",
	"design_tokens",
	"design_fonts",
	"design_text_styles",
	"design_heads",
	"whiteboard_shapes",
	"whiteboard_steps",
	"data_tables",
	"data_rows",
	"error_groups",
	"error_counts",
	"error_samples",
	"deploys",
	"dashboards",
	"automations",
	"automation_versions",
	"automation_triggers",
	"automation_runs",
	"automation_hooks",
	"automation_notices",
	"imports",
	"read_marks",
	"notices",
	"notice_causes",
	"bot_mentions",
	"hosted_bots",
	"bot_tasks",
	"bot_code",
	"changes",
] as const

/** The indexes a search reads: each a table of its own and the five the database keeps under it. */
const WORD_INDEXES = ["doc_words", "issue_words", "message_words", "project_words"].flatMap(
	(index) => ["", "_config", "_content", "_data", "_docsize", "_idx"].map((part) => index + part),
)

/**
 * The tables a backup leaves out, each with why. Every table the workspace has is in TABLES or
 * here (Backup.test.ts): a new one is put in the backup or named here, never forgotten.
 */
export const LEFT_OUT: ReadonlyArray<{ readonly table: string; readonly why: string }> = [
	...WORD_INDEXES.map((table) => ({
		table,
		why: "a search index: the database rebuilds it as the rows it reads go in",
	})),
	{ table: "migrations", why: "which changes to the tables have run: the database's own count" },
	{ table: "sqlite_sequence", why: "the database's own counters" },
	{ table: "amended", why: "retry bookkeeping for a field's current run of saves, not content" },
	{ table: "approvals", why: "a held command waiting for a yes: not history" },
	{ table: "refusals", why: "the gate's log of refused commands: not history" },
	{ table: "beats", why: "a count of readings that moved, for open pages: it starts again" },
	{ table: "blobs_gone", why: "bytes the server has still to delete: a chore, not content" },
	{ table: "code_says", why: "words waiting to be sent to a host: gone once sent" },
	{
		table: "deliveries_seen",
		why: "which deliveries were taken, so a replay does nothing: thirty days of bookkeeping",
	},
	{ table: "design_ops", why: "the ids of ops a canvas applied, so one sent again does nothing" },
	{ table: "doc_heads", why: "a doc's open sitting: its counters begin again from the text" },
	{ table: "doc_items", why: "a doc's blocks, made again from its text when it is next edited" },
	{ table: "doc_ops", why: "the ops of a doc's open sitting: they go when the next begins" },
	// Left out since before this list was kept, and not yet decided: each holds something a
	// person or a host gave the workspace, so whether a backup should carry it is an open question.
	{
		table: "design_versions",
		why: "not decided: the kept versions of a canvas, which undoing a design edit reads",
	},
	{
		table: "connections",
		why: "not decided: the outside servers a bot was given (no credential is here)",
	},
	{ table: "connection_tools", why: "not decided: the tools a person confirmed on a connection" },
	{ table: "standing_approvals", why: "not decided: a bot's standing yes for a tool" },
	{ table: "standing_uses", why: "not decided: the uses of a standing yes" },
	{ table: "code_changes", why: "not decided: pull requests as the code host told of them" },
	{ table: "code_change_checks", why: "not decided: a pull request's checks, as told" },
	{ table: "code_change_fixes", why: "not decided: the issues a pull request says it fixes" },
]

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

/** Tables a backup taken before a rename calls by their old names, and columns likewise. */
const RENAMED_TABLES = new Map([
	["agents", "bots"],
	["agent_mentions", "bot_mentions"],
])
const RENAMED_COLUMNS = new Map([
	["bot_mentions", new Map([["agent", "bot"]])],
	["session_reviews", new Map([["agent", "bot"]])],
	["session_marks", new Map([["agent", "bot"]])],
])

/** A backup's rows under today's names, whichever version of Kira took it. */
const renamed = (from: Backup): Backup["tables"] =>
	Object.fromEntries(
		Object.entries(from.tables).map(([name, held]) => {
			const table = RENAMED_TABLES.get(name) ?? name
			const columns = RENAMED_COLUMNS.get(table)
			return [
				table,
				columns === undefined
					? held
					: held.map((row) =>
							Object.fromEntries(
								Object.entries(row).map(([column, cell]) => [columns.get(column) ?? column, cell]),
							),
						),
			]
		}),
	)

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
		const tables = renamed(from)
		for (const table of TABLES) {
			const columns = columnsOf(sql, table)
			for (const row of tables[table] ?? []) {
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
