import { Schema } from "effect"
import { HELD_BACK } from "../src/Backup.ts"
import { rows } from "../src/Sql.ts"
import type { Bind, Sql } from "../src/Sql.ts"

/** The id of every row that is one person's own, and every word in it. */
export const OWN = "zephyr"
/** The same for a number: past any that a small workspace gives out. */
const NUMBER = 900_001

const Column = Schema.Struct({
	name: Schema.String,
	type: Schema.String,
	notnull: Schema.Int,
	dflt_value: Schema.NullOr(Schema.String),
	pk: Schema.Int,
})

/** The columns that say whose a row is, whatever the table calls them. */
const WHOSE = new Set([
	"person",
	"owner",
	"by",
	"from_person",
	"author",
	"created_by",
	"member",
	"uploader",
	"asker",
])

/** Some of a row's cells, by their columns. */
interface Cells {
	readonly [column: string]: Bind
}
interface SaidOfTables {
	readonly [table: string]: Cells
}

/**
 * What a row needs said to be one person's own, past whose it is and its id: that it is of a direct
 * conversation, a chat with their bot, a memory or a draft. All of them name each other by `OWN`.
 */
const SAID: SaidOfTables = {
	channels: { direct: OWN },
	messages: { home_type: "channel", home: OWN },
	files: { home_type: "message", home: OWN },
	links: { source_type: "message", source: OWN, target_type: "doc" },
	skills: { files: JSON.stringify([{ path: "a.md", size: 1, digest: OWN }]) },
	// the line that says whose the draft is
	changes: { type: "skill", record: OWN, field: "created", kind: "person", door: "screen" },
}

/**
 * Puts one row that is `person`'s own in each table that holds any (HELD_BACK), but the ones left
 * out, as its columns are: a table made tomorrow has one too. `bot` is a bot of theirs. The rows
 * hold no more than says whose they are, so only their own person could not read them.
 */
export const putOwnRows = (
	sql: Sql,
	{ person, bot }: { readonly person: string; readonly bot: string },
	leftOut: ReadonlyArray<string> = [],
): ReadonlyArray<string> => {
	const tables = Object.keys(HELD_BACK).filter((table) => !leftOut.includes(table))
	const known: SaidOfTables = {
		...SAID,
		// on their own machine, so what is said of its lines is theirs too
		code_sessions: { bot, machine: OWN },
		docs: { memory_of: bot },
	}
	// a row may name one of a table whose rows are everyone's, which is not here
	sql.run("PRAGMA foreign_keys = OFF")
	for (const table of tables) {
		const said = known[table] ?? {}
		const cells = rows(
			sql,
			Column,
			'SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_xinfo(?) WHERE hidden = 0',
			table,
		).flatMap((column): ReadonlyArray<readonly [string, Bind]> => {
			const given = said[column.name]
			if (given !== undefined) {
				return [[column.name, given]]
			}
			if (WHOSE.has(column.name)) {
				return [[column.name, person]]
			}
			if (column.name === "bot") {
				return [[column.name, bot]]
			}
			return column.pk > 0 || (column.notnull === 1 && column.dflt_value === null)
				? [[column.name, column.type === "TEXT" ? OWN : NUMBER]]
				: []
		})
		sql.run(
			`INSERT INTO ${table} (${cells.map(([name]) => `"${name}"`).join(", ")}) VALUES (${cells.map(() => "?").join(", ")})`,
			...cells.map(([, cell]) => cell),
		)
	}
	sql.run("PRAGMA foreign_keys = ON")
	return tables
}
