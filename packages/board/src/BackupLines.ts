import { holdRestoredLinks } from "./PublicLinks.ts"
import { Option, Schema } from "effect"
import { refusal } from "./Refused.ts"
import { any, migrate, rows, stepsDone } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"
import { columnsKept, HELD_BACK, mustBeEmpty, placing, TABLES, tablesAsOf } from "./Backup.ts"
import { MIGRATIONS } from "./Tables.ts"
import { holdPendingFiles } from "./BlobCopies.ts"

/**
 * A workspace as lines of text, so one of any size is written and read a stretch at a time, never
 * held whole. The first line says which format this is and how far the workspace had come, each line
 * after it holds rows of one table, and the last says how many rows there were: a file cut short is
 * told from a whole one.
 *
 * It is the workspace as it stood when the first line was read, though people go on working between
 * stretches. A table still to be read is watched: the first time a row of it changes, a trigger puts
 * the row as it was in a log beside it, and the row is read from there.
 *
 * A person's own leaves out what they may not read (HELD_BACK), and that too is as it stood: which
 * rows are held back is written down before anything changes. Asked later, a private message whose
 * conversation was just erased would no longer look private.
 */

const Head = Schema.Struct({
	version: Schema.Literal(2),
	step: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100_000 })),
})
const Cell = Schema.Union([Schema.String, Schema.Finite, Schema.Null])
const Stretch = Schema.Struct({
	table: Schema.String,
	columns: Schema.Array(Schema.String),
	rows: Schema.Array(Schema.Array(Cell)),
})
const End = Schema.Struct({ end: Schema.Literal(true), rows: Schema.Int })
const Line = Schema.fromJsonString(Schema.Union([Head, Stretch, End]))
type Line = typeof Line.Type
const written = Schema.encodeSync(Line)
const read = Schema.decodeOption(Line)

/** About how many bytes of rows are read in one go. A row larger than this is read alone. */
export const TURN_MOST = 4 * 1024 ** 2
/** The most rows looked at in one go. */
const ROWS_MOST = 5000

/** What a table's log is named: the table, after this. */
const LOG = "backup_log_"
const ACTS = ["insert", "update", "delete"] as const
const logOf = (table: string) => `${LOG}${table}`

const Named = Schema.Struct({ name: Schema.String })
/** Takes away every log and trigger: those of a backup that ended with the object it was read in. */
export const dropLogs = (sql: Sql): void => {
	for (const type of ["trigger", "table"] as const) {
		for (const { name } of rows(
			sql,
			Named,
			"SELECT name FROM sqlite_master WHERE type = ? AND name GLOB ?",
			type,
			`${LOG}*`,
		)) {
			sql.run(`DROP ${type} "${name}"`)
		}
	}
}

/** A table as a backup reads it: what its rows are told apart and ordered by, and what is kept of each. */
interface Shape {
	readonly table: (typeof TABLES)[number]
	readonly key: ReadonlyArray<string>
	readonly columns: ReadonlyArray<string>
}

const KeyColumn = Schema.Struct({ name: Schema.String })
const shapeOf = (sql: Sql, table: Shape["table"]): Shape => ({
	table,
	key: any(sql, "SELECT 1 FROM pragma_table_list WHERE name = ? AND wr = 1", table)
		? rows(
				sql,
				KeyColumn,
				"SELECT name FROM pragma_table_xinfo(?) WHERE pk > 0 ORDER BY pk",
				table,
			).map(({ name }) => `"${name}"`)
		: ["rowid"],
	columns: columnsKept(sql, table).map((column) => `"${column}"`),
})

const list = (parts: ReadonlyArray<string>) => parts.join(", ")
const keysOf = ({ key }: Shape) => key.map((_, at) => `backup_k${at}`)

/** From now until `unwatch`, the first change to a row of this table leaves the row as it was in its log. */
const watch = (sql: Sql, shape: Shape) => {
	const { table, key, columns } = shape
	const log = logOf(table)
	const keys = keysOf(shape)
	// no types: each value is kept exactly as the table held it
	sql.run(
		`CREATE TABLE ${log} (${list([...keys, "backup_was", ...columns])}, PRIMARY KEY (${list(keys)}))`,
	)
	// not OR IGNORE: the statement that sets a trigger off decides what a conflict in it does
	const unlogged = (row: "old" | "new") =>
		`WHERE NOT EXISTS (SELECT 1 FROM ${log} WHERE ${keys.map((name, at) => `${name} = ${row}.${key[at] ?? ""}`).join(" AND ")})`
	const was = `INSERT INTO ${log} SELECT ${list([...key.map((name) => `old.${name}`), "1", ...columns.map((name) => `old.${name}`)])} ${unlogged("old")};`
	const wasNot = `INSERT INTO ${log} (${list([...keys, "backup_was"])}) SELECT ${list([...key.map((name) => `new.${name}`), "0"])} ${unlogged("new")};`
	const does = { insert: wasNot, update: `${was} ${wasNot}`, delete: was }
	for (const act of ACTS) {
		sql.run(`CREATE TRIGGER ${log}_${act} AFTER ${act} ON ${table} BEGIN ${does[act]} END`)
	}
}

/** Where the keys of the rows a reader may not have are written down. */
const heldOf = (table: string) => `${LOG}held_${table}`

/** Writes down which rows of a table still to be read are held back from its reader. */
const holdBack = (sql: Sql, shape: Shape, reader: string) => {
	const { table, key } = shape
	const clause = HELD_BACK[table]
	if (clause !== undefined) {
		const keys = keysOf(shape)
		sql.run(`CREATE TABLE ${heldOf(table)} (${list(keys)}, PRIMARY KEY (${list(keys)}))`)
		sql.run(
			`INSERT INTO ${heldOf(table)} SELECT ${list(key.map((name) => `${table}.${name}`))} FROM ${table} WHERE (${clause}) IS NOT TRUE`,
			reader,
		)
	}
}

const unwatch = (sql: Sql, { table }: Shape) => {
	const log = logOf(table)
	sql.run(`DROP TABLE IF EXISTS ${heldOf(table)}`)
	for (const act of ACTS) {
		sql.run(`DROP TRIGGER ${log}_${act}`)
	}
	sql.run(`DROP TABLE ${log}`)
}

const Keyed = Schema.Record(Schema.String, Cell)
const Kept = Schema.Record(Schema.String, Cell)

/** A sum of any number of terms: halved, as the database takes an expression no more than 100 deep. */
const sumOf = (terms: ReadonlyArray<string>): string =>
	terms.length < 3
		? terms.join(" + ")
		: `(${sumOf(terms.slice(0, terms.length / 2))}) + (${sumOf(terms.slice(terms.length / 2))})`

/** Rows after `from`, by their key, until they come to `most` bytes: their line, and where to go on from. */
const stretchOf = (
	sql: Sql,
	shape: Shape,
	from: ReadonlyArray<Bind> | undefined,
	watched: boolean,
	most: number,
	reader: string | undefined,
) => {
	const { table, key, columns } = shape
	const clause = reader === undefined ? undefined : HELD_BACK[table]
	const keys = keysOf(shape)
	const marks = list(key.map(() => "?"))
	/** The rows as they stood: the table's, but for those logged, which are read from the log. */
	const stood = (what: ReadonlyArray<string>, until: ReadonlyArray<Bind> | undefined) => {
		const between = (names: ReadonlyArray<string>) => [
			...(from === undefined ? [] : [`(${list(names)}) > (${marks})`]),
			...(until === undefined ? [] : [`(${list(names)}) <= (${marks})`]),
		]
		const half = (names: ReadonlyArray<string>, source: string, where: ReadonlyArray<string>) =>
			`SELECT * FROM (SELECT ${list([...names.map((name, at) => `${name} AS ${keys[at] ?? ""}`), ...what])}
			FROM ${source}${where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`}
			ORDER BY ${list(names)} LIMIT ${ROWS_MOST})`
		/** Only what the reader may have: by the rule itself until the table is watched, then by what was written down. */
		const theirs = (names: ReadonlyArray<string>) =>
			clause === undefined
				? []
				: watched
					? [
							`NOT EXISTS (SELECT 1 FROM ${heldOf(table)} AS held_row WHERE ${keys.map((name, at) => `held_row.${name} = ${names[at] ?? ""}`).join(" AND ")})`,
						]
					: [`(${clause})`]
		const live = `${table}.`
		const names = key.map((name) => live + name)
		const logged = keys.map((name) => `${logOf(table)}.${name}`)
		const halves = watched
			? [
					half(names, table, [
						...between(names),
						...theirs(names),
						`NOT EXISTS (SELECT 1 FROM ${logOf(table)} AS logged WHERE ${keys.map((name, at) => `logged.${name} = ${names[at] ?? ""}`).join(" AND ")})`,
					]),
					half(logged, logOf(table), [...between(logged), ...theirs(logged), "backup_was = 1"]),
				]
			: [half(names, table, [...theirs(names), ...between(names)])]
		return {
			query: `SELECT * FROM (${halves.join(" UNION ALL ")}) ORDER BY ${list(keys)} LIMIT ${ROWS_MOST}`,
			binds: [
				// the rule names its reader as the first bind, so it comes before the rest
				...(watched || clause === undefined ? [] : [reader ?? ""]),
				...halves.flatMap(() => [...(from ?? []), ...(until ?? [])]),
			],
		}
	}
	// their keys and sizes first: one row may weigh megabytes, so how many fit is not known before
	const size = sumOf(columns.map((name) => `coalesce(octet_length(${name}), 4) + 3`))
	const sizes = stood([`${size} AS backup_size`], undefined)
	let weight = 0
	let last: ReadonlyArray<Bind> | undefined
	for (const row of rows(sql, Keyed, sizes.query, ...sizes.binds)) {
		weight += Number(row["backup_size"])
		if (last !== undefined && weight > most) {
			break
		}
		last = keys.map((name) => row[name] ?? null)
	}
	if (last === undefined) {
		return undefined
	}
	const whole = stood(columns, last)
	const found = rows(sql, Kept, whole.query, ...whole.binds)
	const names = columns.map((name) => name.slice(1, -1))
	const line = written({
		table,
		columns: names,
		rows: found.map((row) => names.map((name) => row[name] ?? null)),
	})
	return { line, last, count: found.length }
}

/** A backup being read. One at a time: a second fails until the first is closed. */
export interface BackupLines {
	/** The next lines, each ended; undefined once all were given. Reads no more than about `most` bytes. */
	readonly next: () => string | undefined
	/** Stops watching. To be called however the reading ends. */
	readonly close: () => void
}

/** The whole workspace, or what `reader` may read of it. */
export const backupLines = (sql: Sql, reader?: string, most: number = TURN_MOST): BackupLines => {
	/** the tables still to be read, the first perhaps in part */
	let left: ReadonlyArray<Shape> | undefined
	let from: ReadonlyArray<Bind> | undefined
	let watched = false
	let count = 0
	let ended = false

	const turn = (): string => {
		const lines: Array<string> = []
		let room = most
		const say = (line: string) => {
			lines.push(line, "\n")
			room -= line.length
		}
		if (left === undefined) {
			if (reader === undefined) {
				holdPendingFiles(sql)
			}
			say(written({ version: 2, step: stepsDone(sql) }))
			left = TABLES.map((table) => shapeOf(sql, table))
		}
		for (let shape = left[0]; shape !== undefined && room > 0; shape = left[0]) {
			const stretch = stretchOf(sql, shape, from, watched, room, reader)
			if (stretch === undefined) {
				if (watched) {
					unwatch(sql, shape)
				}
				left = left.slice(1)
				from = undefined
			} else {
				say(stretch.line)
				from = stretch.last
				count += stretch.count
			}
		}
		if (left.length === 0) {
			say(written({ end: true, rows: count }))
			ended = true
		} else if (!watched) {
			// nothing has come between since the first line: what is still to be read is kept as it is
			left = left.filter(({ table }) => any(sql, `SELECT 1 FROM ${table} LIMIT 1`))
			for (const shape of left) {
				if (reader !== undefined) {
					holdBack(sql, shape, reader)
				}
				watch(sql, shape)
			}
			watched = true
		}
		return lines.join("")
	}

	return {
		next: () => (ended ? undefined : sql.atomically(turn)),
		close: () => {
			ended = true
			if (watched) {
				watched = false
				sql.atomically(() => {
					dropLogs(sql)
				})
			}
		},
	}
}

/** A person's download that has asked for nothing this long has stalled, and another may begin. */
const STALLED = 60_000

/**
 * The backups read of one workspace, one at a time as each watches its tables. The workspace's own
 * comes first: it ends a person's download, which then fails, so nobody can hold it up by reading
 * slowly.
 */
export const makeBackupReads = (sql: Sql) => {
	let reading: { readonly lines: BackupLines; readonly whole: boolean; at: number } | undefined
	const begin = (whole: boolean, at: number, reader?: string) => {
		reading?.lines.close()
		const lines = backupLines(sql, reader)
		const own = { lines, whole, at }
		reading = own
		const mine = () => reading === own
		return {
			next: (now: number): string | undefined => {
				if (!mine()) {
					throw refusal("Unavailable", "Another backup began. Download yours again.")
				}
				own.at = now
				return lines.next()
			},
			close: (): void => {
				if (mine()) {
					reading = undefined
					lines.close()
				}
			},
		}
	}
	return {
		/** The whole workspace, for its bucket. */
		whole: (at: number) => begin(true, at),
		/** What a person may read of it, for them. */
		own: (reader: string, at: number) => {
			if (reading !== undefined && (reading.whole || at - reading.at < STALLED)) {
				throw refusal("Unavailable", "A backup is being made just now. Try again in a minute.")
			}
			return begin(false, at, reader)
		},
	}
}

const notABackup = () => refusal("BadInput", "That is not a backup.")

/**
 * Puts a backup's lines into a workspace that holds nothing yet, in order. The caller runs all of it
 * in one transaction, so that all of it goes in or none.
 */
export const restoringLines = (sql: Sql) => {
	let placed: ReturnType<typeof placing> | undefined
	let count = 0
	let ended = false
	return {
		take: (text: string): void => {
			const line = Option.getOrThrowWith(read(text), notABackup)
			if (ended || "version" in line !== (placed === undefined)) {
				throw notABackup()
			}
			if ("version" in line) {
				mustBeEmpty(sql)
				tablesAsOf(sql, line.step)
				placed = placing(sql)
			} else if ("end" in line) {
				if (line.rows !== count) {
					throw refusal("BadInput", "The backup is missing some of its rows.")
				}
				ended = true
			} else {
				const { table, columns } = line
				placed?.place(
					table,
					line.rows.map((row) =>
						Object.fromEntries(columns.map((column, at) => [column, row[at] ?? null])),
					),
				)
				count += line.rows.length
			}
		},
		/** All lines were taken: the workspace is brought on to today's tables. */
		done: (): void => {
			if (!ended) {
				throw refusal("BadInput", "The backup was cut short.")
			}
			migrate(sql, MIGRATIONS)
			holdRestoredLinks(sql)
		},
	}
}
