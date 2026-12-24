import { DatabaseSync } from "node:sqlite"
import type { Sql } from "../src/Sql.ts"

/** A database at this path, or in memory (":memory:"), as a workspace's would be: for the deployer's tools. */
export const databaseAt = (path: string): Sql => {
	const database = new DatabaseSync(path)
	let depth = 0
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => {
			// a block inside another is a savepoint, as it is in the object's own database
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
}
