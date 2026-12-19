import { Function, Schema } from "effect"

/**
 * The three things the board needs from a database. A Durable Object's own
 * SQLite gives them on Cloudflare (`ctx.storage.sql`), and `node:sqlite`
 * gives them in tests, so the whole board runs in a test with no server.
 */
export interface Sql {
	readonly all: (query: string, ...binds: ReadonlyArray<Bind>) => ReadonlyArray<unknown>
	readonly run: (query: string, ...binds: ReadonlyArray<Bind>) => void
	/**
	 * Everything `work` does, or none of it, at any depth: a block inside another that throws leaves
	 * nothing behind, and the one around it may catch that and go on.
	 */
	readonly atomically: <A>(work: () => A) => A
}

/** What a statement may be given, and what a column holds. */
export type Bind = string | number | null

export const allOf = (where: ReadonlyArray<string>): string =>
	where.map((clause) => `(${clause})`).join(" AND ")

export const whereAll = (where: ReadonlyArray<string>): string =>
	where.length === 0 ? "" : `WHERE ${allOf(where)}`

/** A field's value: what a column holds, or a yes or no (kept as 1 or 0). */
export type Value = Bind | boolean
export const Value = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null])
export const stored = (value: Value): Bind => (typeof value === "boolean" ? (value ? 1 : 0) : value)

/** A yes or no as a column holds it. */
export const Flag = Schema.Literals([0, 1])

/**
 * The most terms one compound SELECT may have (its UNION / UNION ALL parts, a multi-row VALUES
 * list's rows): the Durable Object's SQLite allows five, far fewer than SQLite's default. Board
 * reads are written against this, and the board's test database is opened with it.
 */
export const MAX_COMPOUND_TERMS = 5

/** What reads rows of a kind, made once for each schema and kept with it. */
const readerOf = Function.memoize(<A>(row: Schema.Codec<A, unknown>) =>
	Schema.decodeSync(Schema.Array(row)),
)

/**
 * Reads rows, each checked against what the caller expects of it. `row` is a constant of its
 * module: one built in the call has its reader built in the call too, at some seventy times the
 * cost of reading a row.
 */
export const rows = <A>(
	sql: Sql,
	row: Schema.Codec<A, unknown>,
	query: string,
	...binds: ReadonlyArray<Bind>
): ReadonlyArray<A> => readerOf(row)(sql.all(query, ...binds))

/** Whether a query finds anything. */
export const any = (sql: Sql, query: string, ...binds: ReadonlyArray<Bind>): boolean =>
	sql.all(query, ...binds).length > 0

const StepRow = Schema.Struct({ step: Schema.NullOr(Schema.Int) })

/** How many of its migrations a database has run: 0 for one that is new. */
export const stepsDone = (sql: Sql): number => {
	sql.run("CREATE TABLE IF NOT EXISTS migrations (step INTEGER PRIMARY KEY)")
	const [done] = rows(sql, StepRow, "SELECT MAX(step) AS step FROM migrations")
	return (done?.step ?? -1) + 1
}

/** Statements run once each, in order, and never edited after they ship: add a new one. */
export const migrate = (sql: Sql, migrations: ReadonlyArray<string>) => {
	for (let step = stepsDone(sql); step < migrations.length; step++) {
		sql.atomically(() => {
			for (const statement of splitStatements(migrations[step] ?? "")) {
				sql.run(statement)
			}
			sql.run("INSERT INTO migrations (step) VALUES (?)", step)
		})
	}
}

/** One statement at a time; a trigger's body keeps its own semicolons. */
const splitStatements = (script: string): ReadonlyArray<string> => {
	const statements: Array<string> = []
	let current = ""
	for (const line of script.split("\n")) {
		if (line.trim() === "" || line.trim().startsWith("--")) {
			continue
		}
		current += `${line}\n`
		const trigger = /^\s*CREATE TRIGGER/iu.test(current)
		if (trigger ? /^\s*END;\s*$/iu.test(line) : line.trimEnd().endsWith(";")) {
			statements.push(current)
			current = ""
		}
	}
	return current.trim() === "" ? statements : [...statements, current]
}

/**
 * Runs `work` and takes back everything it wrote, answering what it
 * answered: how a plan says what a run would do without a second copy of
 * the run to drift from it. Only at the top: never inside a transaction.
 */
export const tryOut = <A>(sql: Sql, work: () => A): A => {
	const takenBack = new Error("taken back")
	const answered: Array<A> = []
	try {
		sql.atomically(() => {
			answered.push(work())
			throw takenBack
		})
	} catch (error) {
		if (error !== takenBack) {
			throw error
		}
	}
	const [answer] = answered
	if (answer === undefined) {
		throw takenBack
	}
	return answer
}
