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
export const COMPOUND_TERMS = MAX_COMPOUND_TERMS
export const BOUND_PARAMETERS = 100

/** A statement the platform would refuse, named, with the limit it is past. */
const pastLimit = (query: string, error: unknown): Error => {
	const said = error instanceof Error ? error.message : String(error)
	const limit = said.includes("compound SELECT")
		? `more than ${COMPOUND_TERMS} terms in a compound SELECT`
		: said.includes("too many SQL variables")
			? `more than ${BOUND_PARAMETERS} bound parameters`
			: undefined
	return limit === undefined
		? error instanceof Error
			? error
			: new Error(said)
		: new Error(`A Durable Object's SQLite refuses this statement, ${limit}:\n${query}`)
}

/** A database in memory, as a Durable Object's would be, with its limits. */
export const memory = (): Sql => {
	const database = new DatabaseSync(":memory:", {
		limits: { compoundSelect: COMPOUND_TERMS, variableNumber: BOUND_PARAMETERS },
	})
	const prepare = (query: string) => {
		try {
			return database.prepare(query)
		} catch (error) {
			throw pastLimit(query, error)
		}
	}
	let depth = 0
	return {
		all: (query, ...binds) => prepare(query).all(...binds),
		run: (query, ...binds) => {
			prepare(query).run(...binds)
		},
		atomically: (work) => {
			if (depth > 0) {
				return work()
			}
			depth += 1
			database.exec("BEGIN")
			try {
				const result = work()
				database.exec("COMMIT")
				return result
			} catch (error) {
				database.exec("ROLLBACK")
				throw error
			} finally {
				depth -= 1
			}
		},
	}
}
