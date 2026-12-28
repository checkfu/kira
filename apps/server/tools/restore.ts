// The command line for RestoreStep.ts: `bun run restore --help`. Credentials are the ones `cf` already
// has; nothing is read or printed here.
import { execFileSync } from "node:child_process"
import {
	closeSync,
	createReadStream,
	mkdtempSync,
	openSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { createInterface } from "node:readline"
import { parseArgs } from "node:util"
import { databaseAt } from "../../../packages/board/tools/DatabaseAt.ts"
import { DUMP_PREFIX } from "../src/DumpRoute.ts"
import { askDoor, cfBucket, orStopped, runCf } from "./CfWorld.ts"
import { seedFile } from "./SeedFile.ts"
import { newestBackup, restore } from "./RestoreStep.ts"

const { values } = parseArgs({
	options: {
		files: { type: "string" },
		copies: { type: "string" },
		door: { type: "string" },
		from: { type: "string" },
		backup: { type: "string" },
		cf: { type: "string", default: "cf" },
		help: { type: "boolean", default: false },
	},
})
const USAGE = `Puts a whole workspace back into an empty deployment, files included, and names what is missing.
It checks the backup first. It is safe to run again: a workspace that holds something is left alone.

  --files <name>    the empty deployment's files bucket
  --copies <name>   its copies bucket
  --door <url>      its door address
  --from <name>     the bucket with the backups and files, when it is another deployment's:
                    its copies bucket, or its files bucket. Left out: --copies
  --backup <what>   a backup's key in that bucket, or a file here. Left out: the newest
  --cf <path>       the cf command, if it is not on the path`
const { files, copies, door, cf } = values
if (values.help || files === undefined || copies === undefined || door === undefined) {
	process.stdout.write(`${USAGE}\n`)
	process.exit(values.help ? 0 : 2)
}

const folder = mkdtempSync(join(tmpdir(), "restore-"))

/** Saves an object as a file here; false when the bucket would not give it. */
const save = (bucket: string, key: string, path: string): boolean => {
	const out = openSync(path, "w")
	try {
		execFileSync(cf, ["r2", "objects", "get", key, "--bucket-name", bucket], {
			stdio: ["ignore", out, "ignore"],
		})
		return true
	} catch {
		return false
	} finally {
		closeSync(out)
	}
}
const send = (bucket: string, key: string, path: string, kind: string) =>
	void runCf(
		cf,
		["r2", "objects", "put", key, "--bucket-name", bucket, "--file", path, "--content-type", kind],
		["ignore", "ignore", "inherit"],
	)

/** The backup to use, as a file here; undefined when there is none. */
const chosen = async (): Promise<string | undefined> => {
	const source = values.from ?? copies
	const given = values.backup
	if (given !== undefined && !given.startsWith(DUMP_PREFIX)) {
		return given
	}
	const key = given ?? newestBackup(await cfBucket(cf, source).keys(DUMP_PREFIX))
	if (key === undefined) {
		return undefined
	}
	const local = join(folder, key.endsWith(".json") ? "backup.json" : "backup.ndjson")
	if (!save(source, key, local)) {
		return undefined
	}
	process.stdout.write(`Using ${key}.\n`)
	return local
}

const putBack = async (): Promise<boolean> => {
	const selected = await chosen()
	if (selected === undefined) {
		process.stderr.write("No backup could be read from that bucket.\n")
		return false
	}
	let path: string
	try {
		path = seedFile(selected, folder)
	} catch {
		process.stderr.write(
			"The older JSON backup could not be prepared. Check the file and available disk space.\n",
		)
		return false
	}
	const { from } = values
	return restore(databaseAt(join(folder, "check.sqlite")), {
		backup: () => createInterface({ input: createReadStream(path), crlfDelay: Infinity }),
		leave: (key) => Promise.resolve(send(files, key, path, "application/x-ndjson")),
		from:
			from === undefined
				? undefined
				: (key) => {
						const file = join(folder, "file")
						return Promise.resolve(save(from, key, file) ? readFileSync(file) : undefined)
					},
		copies: {
			keys: cfBucket(cf, copies).keys,
			put: (key, bytes, kind) => {
				const file = join(folder, "file")
				writeFileSync(file, bytes)
				return Promise.resolve(send(copies, key, file, kind))
			},
		},
		ask: () => askDoor(door.replace(/\/+$/u, ""), "/seed"),
		write: cfBucket(cf, files).put,
		read: (key) => {
			const file = join(folder, "report.json")
			return Promise.resolve(save(files, key, file) ? readFileSync(file, "utf8") : undefined)
		},
		pause: (ms) =>
			new Promise((resolve) => {
				setTimeout(resolve, ms)
			}),
		say: (line) => void process.stdout.write(`${line}\n`),
	})
}

let done = false
try {
	done = await orStopped(putBack)
} finally {
	rmSync(folder, { recursive: true, force: true })
}
process.exit(done ? 0 : 1)
