import { DatabaseSync } from "node:sqlite"
import { MAX_COMPOUND_TERMS } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"

// A Durable Object's SQLite is stricter than SQLite's defaults, and a statement past its limits
// passes here and fails only once deployed. The two that have bitten:
// - terms in one compound SELECT (UNION, UNION ALL, INTERSECT, EXCEPT): a deployed board refused
//   one of 8 with "too many terms in compound SELECT"; Cloudflare's D1 limits page gives 5
//   (developers.cloudflare.com/d1/platform/limits), the Durable Objects page says nothing of it
// - bound parameters in one statement: Cloudflare's Durable Objects limits page gives 100 per
//   query (developers.cloudflare.com/durable-objects/platform/limits)
// - the bytes of one LIKE or GLOB pattern: a deployed board refused Search on a sentence of 14
//   words with "LIKE or GLOB pattern too complex", a pattern of 56 bytes; the platform caps
//   SQLITE_LIMIT_LIKE_PATTERN_LENGTH at 50, where SQLite's default is 50,000
export const COMPOUND_TERMS = MAX_COMPOUND_TERMS
export const BOUND_PARAMETERS = 100
export const LIKE_PATTERN_BYTES = 50

/** A statement the platform would refuse, named, with the limit it is past. */
const pastLimit = (query: string, error: unknown): Error => {
	const said = error instanceof Error ? error.message : String(error)
	const limit = said.includes("compound SELECT")
		? `more than ${COMPOUND_TERMS} terms in a compound SELECT`
		: said.includes("too many SQL variables")
			? `more than ${BOUND_PARAMETERS} bound parameters`
			: said.includes("LIKE or GLOB pattern too complex")
				? `a LIKE or GLOB pattern of more than ${LIKE_PATTERN_BYTES} bytes`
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

/** A database in memory, as a Durable Object's would be, with its limits. */
export const memory = (): Sql => opened().sql

/**
 * Makes databases that each begin as `fill` left the first one. Running the migrations takes far
 * longer than copying what they made, so a test that needs hundreds of boards copies one.
 */
export const copiesOf = (fill: (sql: Sql) => void): (() => Sql) => {
	const first = opened()
	fill(first.sql)
	const image = first.database.serialize()
	return () => {
		const { database, sql } = opened()
		database.deserialize(image)
		return sql
	}
}

const opened = () => {
	const database = new DatabaseSync(":memory:", {
		limits: {
			compoundSelect: COMPOUND_TERMS,
			variableNumber: BOUND_PARAMETERS,
			likePatternLength: LIKE_PATTERN_BYTES,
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
	return { database, sql }
}
