// The deployer's step for putting a whole workspace back into an empty deployment, files included. It is
// run from a terminal by whoever holds the buckets' credentials, never from the app. It checks the backup
// here first, so a bad one never reaches the deployment, and each part of it may be done again: files
// already there are not copied twice, and a workspace that holds something is never restored into.
import { createHash } from "node:crypto"
import { Schema } from "effect"
import { makeBoard } from "@kira/board/Board"
import { restoringLines } from "@kira/board/BackupLines"
import { rows } from "@kira/board/Sql"
import type { Sql } from "@kira/board/Sql"
import { DUMP_PREFIX, newestLeftAt } from "../src/DumpRoute.ts"
import { FileReport, RECEIPT_KEY, RESTORED_KEY } from "../src/FileCopies.ts"
import { SEED_LINES_KEY } from "../src/SeedRoute.ts"

type FileBody = AsyncIterable<Uint8Array> | Iterable<Uint8Array>

/** What the step needs of the world, so a test can stand in for it. */
export interface RestoreWorld {
	/** The lines of the backup chosen. */
	readonly backup: () => AsyncIterable<string>
	/** Leaves the backup in the empty deployment's files bucket. */
	readonly leave: (key: string) => Promise<void>
	/** With --from, check this deployment's second bucket before fetching a replacement. */
	readonly from:
		| {
				readonly current: (key: string) => FileBody | undefined
				/** Upload the very file that was checked, without keeping it in memory. */
				readonly fetch: (
					key: string,
				) => { readonly body: FileBody; readonly put: (kind: string) => void } | undefined
		  }
		| undefined
	readonly check: () => Promise<number>
	/** Asks the door to restore: the status of its answer, and what it said. */
	readonly ask: () => Promise<{ readonly status: number; readonly text: string }>
	/** A text in the files bucket; undefined when it is not there. */
	readonly read: (key: string) => Promise<string | undefined>
	readonly pause: (ms: number) => Promise<void>
	readonly say: (line: string) => void
}

const FileRow = Schema.Struct({
	blob: Schema.String,
	name: Schema.String,
	kind: Schema.String,
	size: Schema.Int,
	digest: Schema.String,
})
const matchesFile = async (file: typeof FileRow.Type, body: FileBody | undefined) => {
	if (body === undefined) {
		return false
	}
	const hash = createHash("sha256")
	let size = 0
	for await (const chunk of body) {
		size += chunk.byteLength
		hash.update(chunk)
	}
	return size === file.size && hash.digest("hex") === file.digest
}

/** What a workspace that holds something answers (a refusal, IdTaken). */
const HOLDS_SOMETHING = 409
export const REPORT_WAIT = 10_000
/** How long the report is waited for: files are looked at 20 at a time. */
export const REPORT_TRIES = 360

/** The newest of the backups a bucket has. */
export const newestBackup = (keys: ReadonlyArray<string>): string | undefined => {
	const at = newestLeftAt(keys)
	return keys.find((key) => key.startsWith(DUMP_PREFIX) && newestLeftAt([key]) === at && at > 0)
}

const fileCount = (count: number) => (count === 1 ? "1 file" : `${count} files`)

/** Puts the workspace back; answers whether it, and every file it had, is there. */
export const restore = async (sql: Sql, world: RestoreWorld): Promise<boolean> => {
	makeBoard(sql)
	const into = restoringLines(sql)
	const receipt = createHash("sha256")
	try {
		for await (const line of world.backup()) {
			into.take(line)
			receipt.update(line).update("\n")
		}
		into.done()
	} catch (error) {
		world.say(
			`Not restored: the backup can't be used. ${error instanceof Error ? error.message : String(error)}`,
		)
		return false
	}
	const files = rows(
		sql,
		FileRow,
		"SELECT blob, name, kind, size, digest FROM files WHERE home IS NOT NULL ORDER BY name, id",
	)
	world.say(`The backup is whole. It names ${fileCount(files.length)}.`)

	const status = await world.check()
	if (status !== 204 && status !== HOLDS_SOMETHING) {
		world.say(
			`Could not check the workspace (${status}). Check the door URL and deployment version. Nothing was uploaded.`,
		)
		return false
	}
	const copyFiles = async () => {
		if (world.from !== undefined && files.length > 0) {
			let present = 0
			let copied = 0
			for (const file of files) {
				if (await matchesFile(file, world.from.current(file.blob))) {
					present += 1
					continue
				}
				const source = world.from.fetch(file.blob)
				// one that is gone, or not the bytes it was, is said by name in the report
				if (source !== undefined && (await matchesFile(file, source.body))) {
					source.put(file.kind)
					copied += 1
				}
			}
			world.say(
				`Copied ${fileCount(copied)}, and ${present} ${present === 1 ? "was" : "were"} there already.`,
			)
		}
	}
	const empty = status === 204
	const before = empty ? await world.read(RESTORED_KEY) : undefined
	if (empty) {
		await copyFiles()
		await world.leave(SEED_LINES_KEY)
	}
	const answer = empty ? await world.ask() : undefined
	const retry = answer === undefined || answer.status === HOLDS_SOMETHING
	let text: string | undefined
	if (retry) {
		text = await world.read(RESTORED_KEY)
		if (answer !== undefined) {
			world.say(`${answer.text} The database was not replaced. Check any files just copied.`)
		} else if (text === undefined) {
			world.say("This workspace already holds something. Nothing in it was changed.")
		}
		if (text === undefined) {
			return false
		}
		world.say("Checking the last restore into this workspace.")
	} else if (answer.status === 200) {
		world.say("Waiting for the workspace to confirm the backup and check its files.")
	} else {
		world.say(`Not restored (${answer.status}): ${answer.text}. Run this again.`)
		return false
	}

	for (let tried = 0; text === undefined && tried < REPORT_TRIES; tried += 1) {
		await world.pause(REPORT_WAIT)
		const now = await world.read(RESTORED_KEY)
		text = now === before ? undefined : now
	}
	if (text === undefined) {
		world.say(
			`The files are still being looked for. ${RESTORED_KEY} in the files bucket says which are missing once that is done.`,
		)
		return false
	}
	const { backup, kept, missing } = Schema.decodeSync(FileReport)(text)
	// An older command hashed the lines and the report together. Only accept it on retry.
	const matches =
		backup === undefined
			? retry && (await world.read(RECEIPT_KEY)) === receipt.update(text).digest("hex")
			: backup === receipt.digest("hex") &&
				(missing.length > 0 ||
					(await world.read(RECEIPT_KEY)) === createHash("sha256").update(text).digest("hex"))
	if (!matches || (missing.length === 0 && kept !== new Set(files.map((file) => file.blob)).size)) {
		world.say("The last report does not confirm that this backup was restored.")
		return false
	}
	if (!empty) {
		await copyFiles()
	}
	world.say(
		`${fileCount(kept)} ${kept === 1 ? "is" : "are"} there, and ${missing.length} ${missing.length === 1 ? "is" : "are"} missing.`,
	)
	for (const file of missing) {
		world.say(`  missing: ${file.name} (${file.blob})`)
	}
	return missing.length === 0
}
