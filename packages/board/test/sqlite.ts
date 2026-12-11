import { DatabaseSync } from "node:sqlite"
import type { Sql } from "../src/Sql.ts"

/** A database in memory, as a Durable Object's would be. */
export const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	let depth = 0
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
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
