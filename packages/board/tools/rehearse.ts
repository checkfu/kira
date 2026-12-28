// Rehearses a deploy against a workspace's backup, with no one watching:
//
//   node packages/board/tools/rehearse.ts /path/to/backup.ndjson
//
// The backup is restored into a database in memory under this code, and everything the Api and
// the door serve is read (src/Rehearse.ts). It prints what could not be read or was left out,
// and exits 1 if there was anything, 2 if the file is not a backup. It writes nothing, and the
// file is read where it is: no workspace's rows belong in this repository.
import { closeSync, openSync, readFileSync, readSync } from "node:fs"
import { Effect, Option, Schema } from "effect"
import { Backup } from "../src/Backup.ts"
import { rehearse } from "../src/Rehearse.ts"
import { databaseAt } from "./DatabaseAt.ts"

/** Keep the database transaction synchronous while reading one stretch at a time. */
function* lines(path: string) {
	const bytes = new Uint8Array(256 * 1024)
	const decoder = new TextDecoder("utf-8", { fatal: true })
	const file = openSync(path, "r")
	try {
		let pending = ""
		for (let size = readSync(file, bytes); size > 0; size = readSync(file, bytes)) {
			const parts = (pending + decoder.decode(bytes.subarray(0, size), { stream: true })).split(
				"\n",
			)
			pending = parts.pop() ?? ""
			yield* parts
		}
		pending += decoder.decode()
		if (pending !== "") {
			yield pending
		}
	} finally {
		closeSync(file)
	}
}

const [path] = process.argv.slice(2)
if (path === undefined) {
	process.stderr.write(
		"Give the path of a backup: node packages/board/tools/rehearse.ts backup.ndjson\n",
	)
	process.exit(2)
}
const backup = path.endsWith(".ndjson")
	? lines(path)
	: Option.getOrUndefined(
			Schema.decodeOption(Schema.fromJsonString(Backup))(readFileSync(path, "utf8")),
		)
if (backup === undefined) {
	process.stderr.write("That file is not a backup.\n")
	process.exit(2)
}
const { reads, findings } = await Effect.runPromise(
	rehearse(databaseAt(":memory:"), backup, Date.now()),
)
if (findings[0]?.read === "restore" && findings[0].of === "") {
	process.stderr.write("That backup could not be restored. " + findings[0].why + "\n")
	process.exit(2)
}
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
