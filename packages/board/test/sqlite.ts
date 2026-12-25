import { DatabaseSync } from "node:sqlite"
import { MAX_COMPOUND_TERMS, migrate } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"

// A Durable Object's SQLite is stricter than SQLite's defaults, and a statement past its limits
// passes here and fails only once deployed. Those that have bitten:
// - terms in one compound SELECT (UNION, UNION ALL, INTERSECT, EXCEPT): a deployed board refused
//   one of 8 with "too many terms in compound SELECT"; Cloudflare's D1 limits page gives 5
//   (developers.cloudflare.com/d1/platform/limits), the Durable Objects page says nothing of it
// - bound parameters in one statement: Cloudflare's Durable Objects limits page gives 100 per
//   query (developers.cloudflare.com/durable-objects/platform/limits)
// - the bytes of one LIKE or GLOB pattern: a deployed board refused Search on a sentence of 14
//   words with "LIKE or GLOB pattern too complex", a pattern of 56 bytes; the platform caps
//   SQLITE_LIMIT_LIKE_PATTERN_LENGTH at 50, where SQLite's default is 50,000
// - how deep one expression may go: a local run's own runtime refused a sum of a table's columns
//   with "Expression tree is too large (maximum depth 100)", where SQLite's default is 1,000
// - columns in one table, or in what one SELECT answers: a local run's own runtime refused a table
//   of 101 with "too many columns", where SQLite's default is 2,000. A migration past it never ends
export const COMPOUND_TERMS = MAX_COMPOUND_TERMS
export const BOUND_PARAMETERS = 100
export const LIKE_PATTERN_BYTES = 50
export const EXPRESSION_DEPTH = 100
export const COLUMNS = 100

/** A statement the platform would refuse, named, with the limit it is past. */
const pastLimit = (query: string, error: unknown): Error => {
	const said = error instanceof Error ? error.message : String(error)
	const limit = said.includes("compound SELECT")
		? `more than ${COMPOUND_TERMS} terms in a compound SELECT`
		: said.includes("too many SQL variables")
			? `more than ${BOUND_PARAMETERS} bound parameters`
			: said.includes("LIKE or GLOB pattern too complex")
				? `a LIKE or GLOB pattern of more than ${LIKE_PATTERN_BYTES} bytes`
				: said.includes("Expression tree is too large")
					? `an expression more than ${EXPRESSION_DEPTH} deep`
					: said.includes("too many columns")
						? `more than ${COLUMNS} columns`
						: undefined
	return limit === undefined
		? error instanceof Error
			? error
			: new Error(said)
		: new Error(`A Durable Object's SQLite refuses this statement, ${limit}:\n${query}`)
}

// a pattern's length is checked as the statement runs, with its binds
const running = <A>(query: string, work: () => A): A => {
	try {
		return work()
	} catch (error) {
		throw pastLimit(query, error)
	}
}

/**
 * A new workspace's database in memory, with a Durable Object's limits: every migration has run and
 * nobody has joined. A copy, as running them takes half a second and a test file makes many.
 */
export const memory = (): Sql => migrated().sql

/** One no migration has run on, for a test that runs them itself. */
export const unmigrated = (): Sql => opened().sql

/** The same, with the transaction the object's storage has for work that waits for things. */
export const memoryStorage = () => {
	const { database, sql, within } = migrated()
	const transaction = async <A>(work: () => Promise<A>): Promise<A> => {
		database.exec("BEGIN")
		within(1)
		try {
			const result = await work()
			database.exec("COMMIT")
			return result
		} catch (error) {
			database.exec("ROLLBACK")
			throw error
		} finally {
			within(-1)
		}
	}
	return { sql, transaction }
}

/** Makes databases that each begin as `fill` left the first one, which is filled once one is asked for. */
const copying = (fill: (sql: Sql) => void) => {
	let image: ReturnType<DatabaseSync["serialize"]> | undefined
	const filled = () => {
		const first = opened()
		fill(first.sql)
		return first.database.serialize()
	}
	return () => {
		image ??= filled()
		const made = opened()
		made.database.deserialize(image)
		return made
	}
}

const migrated = copying((sql) => migrate(sql, MIGRATIONS))

/** Makes databases that each begin as `fill` left the first one, for a test that needs many filled alike. */
export const copiesOf = (fill: (sql: Sql) => void): (() => Sql) => {
	const copy = copying(fill)
	return () => copy().sql
}

const opened = () => {
	const database = new DatabaseSync(":memory:", {
		limits: {
			compoundSelect: COMPOUND_TERMS,
			variableNumber: BOUND_PARAMETERS,
			likePatternLength: LIKE_PATTERN_BYTES,
			exprDepth: EXPRESSION_DEPTH,
			column: COLUMNS,
		},
	})
	const prepare = (query: string) => {
		try {
			return database.prepare(query)
		} catch (error) {
			throw pastLimit(query, error)
		}
	}
	let depth = 0
	const sql: Sql = {
		all: (query, ...binds) => running(query, () => prepare(query).all(...binds)),
		run: (query, ...binds) => {
			running(query, () => prepare(query).run(...binds))
		},
		atomically: (work) => {
			// as the object's own `transactionSync` does at any depth (apps/server/test/BoardSql.test.ts)
			const block = `nested_${depth}`
			const [begin, keep, takeBack] =
				depth === 0
					? ["BEGIN", "COMMIT", "ROLLBACK"]
					: [`SAVEPOINT ${block}`, `RELEASE ${block}`, `ROLLBACK TO ${block}; RELEASE ${block}`]
			database.exec(begin)
			depth += 1
			try {
				const result = work()
				database.exec(keep)
				return result
			} catch (error) {
				database.exec(takeBack)
				throw error
			} finally {
				depth -= 1
			}
		},
	}
	return {
		database,
		sql,
		/** A transaction begun or ended outside `atomically`, so that one inside it is a block of its own. */
		within: (by: 1 | -1) => {
			depth += by
		},
	}
}
