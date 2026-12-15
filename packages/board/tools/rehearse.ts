// Rehearses a deploy against a workspace's backup, with no one watching:
//
//   node packages/board/tools/rehearse.ts /path/to/backup.json
//
// The backup is restored into a database in memory under this code, and everything the Api and
// the door serve is read (src/Rehearse.ts). It prints what could not be read or was left out,
// and exits 1 if there was anything, 2 if the file is not a backup. It writes nothing, and the
// file is read where it is: no workspace's rows belong in this repository.
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { Effect, Option, Schema } from "effect"
import { Backup } from "../src/Backup.ts"
import { rehearse } from "../src/Rehearse.ts"
import type { Sql } from "../src/Sql.ts"

/** A database in memory, as a workspace's would be. */
const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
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

const [path] = process.argv.slice(2)
if (path === undefined) {
	process.stderr.write(
		"Give the path of a backup: node packages/board/tools/rehearse.ts backup.json\n",
	)
	process.exit(2)
}
const backup = Option.getOrUndefined(
	Schema.decodeOption(Schema.fromJsonString(Backup))(readFileSync(path, "utf8")),
)
if (backup === undefined) {
	process.stderr.write("That file is not a backup.\n")
	process.exit(2)
}
const { reads, findings } = await Effect.runPromise(rehearse(memory(), backup, Date.now()))
for (const finding of findings) {
	process.stderr.write(
		`${[finding.read, finding.of, finding.why].filter((part) => part !== "").join(" — ")}\n`,
	)
}
process.stdout.write(
	findings.length === 0
		? `Rehearsed: ${reads} reads, and the door's, all answered.\n`
		: `Rehearsed: ${findings.length} of the reads failed or left a row out (${reads} made, and the door's).\n`,
)
process.exit(findings.length === 0 ? 0 : 1)
