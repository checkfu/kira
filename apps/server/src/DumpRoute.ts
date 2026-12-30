import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Semaphore from "effect/Semaphore"
import type { BackupRecord } from "./BackupRecord.ts"
import { makeFileGate } from "./FileGate.ts"
import { recovering } from "./Recover.ts"

/**
 * Asks the workspace to leave a backup of itself in its own bucket. Anyone
 * may ask, and is told nothing but that it was kept: the backup goes only to
 * the bucket, which has no public address and only the deployment's owner
 * can read. So whoever deployed kira can take a backup with nobody signed in,
 * before changing how the board is stored. One a minute at most.
 */
export const DUMP_PATH = "/api/dump"
/** Where backups are left, and nothing else is. */
export const DUMP_PREFIX = "dump/backup-"
/** Where a backup is left: one object for each time it was asked, a line of JSON to each stretch of rows. */
const dumpKey = (at: number) => `${DUMP_PREFIX}${at}.ndjson`
const APART = 60_000
// Which backups are kept goes by when each was left, never by how many came after: at most
// about 10 + 48 + 30 are kept, whoever asks and however often.
/** The newest backups, all kept: a deploy reads the newest. */
export const DUMPS_NEWEST = 10
/** For this long back, the first backup of each hour is kept too. */
export const HOURLY_FOR = 48 * 60 * 60 * 1000
/** For this long back, the first backup of each day is kept too. */
export const DAILY_FOR = 30 * 24 * 60 * 60 * 1000
const HOUR = 3_600_000
const DAY = 86_400_000

/** When a backup's key says it was left; none for a key that is not a backup's. Older ones are one JSON text each. */
const leftAt = (key: string): number | undefined => {
	const found = /^dump\/backup-(\d+)\.(?:nd)?json$/u.exec(key)?.[1]
	return found === undefined ? undefined : Number(found)
}

/** When the newest backup among these keys was left; before all time when there is none. */
export const newestLeftAt = (keys: ReadonlyArray<string>): number =>
	keys.reduce((newest, key) => Math.max(newest, leftAt(key) ?? newest), Number.NEGATIVE_INFINITY)

const TOO_SOON = HttpServerResponse.text("A backup was kept a moment ago", { status: 429 })

/**
 * The backups to delete, newest first: every one that is not among the newest `DUMPS_NEWEST`,
 * nor the first of its hour for `HOURLY_FOR` back, nor the first of its day for `DAILY_FOR`
 * back. The first of an hour or a day stays until it ages out, however many are left after
 * it, so asking again and again pushes out none from before. A key under the prefix that is
 * not a backup's is never deleted.
 */
const dumpsToDrop = (keys: ReadonlyArray<string>, now: number): ReadonlyArray<string> => {
	const newestFirst = keys
		.flatMap((key) => {
			const at = leftAt(key)
			return at === undefined ? [] : [{ key, at }]
		})
		.toSorted((one, other) => other.at - one.at)
	const keep = new Set(newestFirst.slice(0, DUMPS_NEWEST).map(({ key }) => key))
	// oldest first, so the first seen of each hour and each day is the oldest in it
	const hours = new Set<number>()
	const days = new Set<number>()
	for (const { key, at } of newestFirst.toReversed()) {
		const hour = Math.floor(at / HOUR)
		if (now - at < HOURLY_FOR && !hours.has(hour)) {
			hours.add(hour)
			keep.add(key)
		}
		const day = Math.floor(at / DAY)
		if (now - at < DAILY_FOR && !days.has(day)) {
			days.add(day)
			keep.add(key)
		}
	}
	return newestFirst.flatMap(({ key }) => (keep.has(key) ? [] : [key]))
}

/** One page of a bucket's keys, as the bucket lists them. */
interface Listed {
	readonly objects: ReadonlyArray<{ readonly key: string }>
	readonly truncated: boolean
	readonly cursor?: string
}
/** The most pages of keys read for one tidy: 20,000 keys. More than that waits for the next. */
const LIST_PAGES_MOST = 20

/** Every key under a prefix, a page at a time. */
export const keysUnder = <E, R>(
	list: (options: {
		readonly prefix: string
		readonly cursor?: string
	}) => Effect.Effect<Listed, E, R>,
	prefix: string,
): Effect.Effect<ReadonlyArray<string>, E, R> =>
	Effect.gen(function* () {
		const keys: Array<string> = []
		let cursor: string | undefined = undefined
		for (let page = 0; page < LIST_PAGES_MOST; page += 1) {
			const listed: Listed = yield* list(cursor === undefined ? { prefix } : { prefix, cursor })
			keys.push(...listed.objects.map((each) => each.key))
			if (!listed.truncated || listed.cursor === undefined) {
				break
			}
			cursor = listed.cursor
		}
		return keys
	})

/** What leaving a backup needs of the bucket: to keep text under a key, and to tidy the old ones. */
interface DumpBucket<E, R> {
	/** Keeps the text `next` gives under a key, until it gives undefined: how many bytes it came to. */
	readonly write: (
		key: string,
		next: Effect.Effect<string | undefined>,
	) => Effect.Effect<number, E, R>
	/** Every key that starts with `prefix`. */
	readonly list: (prefix: string) => Effect.Effect<ReadonlyArray<string>, E, R>
	readonly delete: (keys: ReadonlyArray<string>) => Effect.Effect<void, E, R>
	/** The second bucket, which has every backup and every file as well. */
	readonly second: {
		readonly list: (prefix: string) => Effect.Effect<ReadonlyArray<string>, E, R>
		readonly delete: (keys: ReadonlyArray<string>) => Effect.Effect<void, E, R>
		/** False only if the primary backup disappeared before it could be copied. */
		readonly copy: (key: string, bytes: number) => Effect.Effect<boolean, E, R>
	}
}

/** What came of trying to leave a backup. */
type Kept = "Kept" | "TooSoon" | "Failed"

/** A bucket with none of the backups it had is another in its place: every file is looked at again. */
const keepSecond = <E, R>(
	board: Board,
	second: DumpBucket<E, R>["second"],
	backup: { readonly at: number; readonly bytes: number },
	checkForLoss: boolean,
) =>
	Effect.gen(function* () {
		const { at, bytes } = backup
		const there = yield* second.list(DUMP_PREFIX)
		if (checkForLoss && there.length === 0) {
			board.copies.again(at)
		}
		return (yield* second.copy(dumpKey(at), bytes)) ? there : ("Missing" as const)
	})

/** Drop old backups and the files that no backup kept in either bucket can name. */
const tidySecond = <E, R>(
	board: Board,
	second: DumpBucket<E, R>["second"],
	at: number,
	first: ReadonlyArray<string> | undefined,
	there: ReadonlyArray<string>,
) =>
	Effect.gen(function* () {
		const all = [...there, dumpKey(at)]
		const drop = dumpsToDrop(all, at)
		if (drop.length > 0) {
			yield* second.delete(drop)
		}
		if (first === undefined) {
			return
		}
		// A backup dropped here can still be among the first bucket's newest, or its tidy failed.
		const oldest = [...first, ...all.filter((key) => !drop.includes(key))].reduce(
			(least, key) => Math.min(least, leftAt(key) ?? least),
			at,
		)
		const unnamed = board.copies.unnamed(oldest, at)
		if (unnamed.length > 0) {
			yield* second.delete(unnamed)
			board.copies.dropped(unnamed)
		}
	})

/**
 * Leaves a backup of the workspace in its bucket, for whoever asks and for the nightly clock alike,
 * and says in the workspace's record that it was tried and what came of it. One a minute at most.
 */
export const makeBackupKeeping = <E, R>(
	board: Board,
	bucket: DumpBucket<E, R>,
	record: BackupRecord,
): Effect.Effect<Kept, never, R> => {
	// what this workspace remembers since it last woke: enough to turn most askers away unread
	let last = Number.NEGATIVE_INFINITY
	// The bucket is waited for, and others ask meanwhile: one backup is read at a time, since each
	// watches the tables it has still to read. Whoever asks meanwhile is told "a moment ago".
	const one = Semaphore.makeUnsafe(1)
	const { sweep } = makeFileGate(board, bucket.delete)
	return Effect.gen(function* () {
		const at = yield* Clock.currentTimeMillis
		if (at - last < APART) {
			return "TooSoon"
		}
		// a workspace just woken remembers nothing, so the bucket says when the newest was left:
		// waking it again and again keeps no more than one a minute
		const listed = yield* bucket
			.list(DUMP_PREFIX)
			.pipe(recovering("backup: the backups kept could not be listed", undefined, "Warn"))
		const keys = listed ?? []
		last = Math.max(last, newestLeftAt(keys))
		if (at - last < APART) {
			return "TooSoon"
		}
		// counted before it is kept, so one that fails waits its minute too: a workspace whose
		// backup cannot be kept is not read again for every asker
		last = at
		yield* record.began(at)
		const before = record.now().last !== null
		const recheck = before && keys.length === 0
		const bytes = yield* Effect.acquireUseRelease(
			Effect.sync(() => {
				// The new backup hides an empty bucket, even if its listing failed or the copy never runs.
				if (recheck) {
					board.copies.again(at)
				}
				return board.backupLines(at)
			}),
			(lines) =>
				bucket.write(
					dumpKey(at),
					Effect.sync(() => lines.next(at)),
				),
			(lines) => Effect.sync(lines.close),
		).pipe(Effect.tapCause(() => record.failed))
		const copied = yield* keepSecond(board, bucket.second, { at, bytes }, before && !recheck).pipe(
			recovering("backup: kept, but not in the second bucket", undefined),
		)
		if (copied === "Missing") {
			yield* record.failed
			return yield* Effect.fail("the primary backup disappeared before copying")
		}
		yield* record.kept({ at, bytes }, copied !== undefined)
		if (copied !== undefined) {
			yield* tidySecond(board, bucket.second, at, listed, copied).pipe(
				recovering(
					"backup: old backups and files in the second bucket could not be removed",
					undefined,
					"Warn",
				),
			)
		}
		// the old ones go once the new one is kept; a tidy that fails is logged, and the backup
		// was still kept: the next one tidies again
		const drop = dumpsToDrop([...keys, dumpKey(at)], at)
		yield* (drop.length === 0 ? Effect.void : bucket.delete(drop)).pipe(
			recovering("backup: the old backups could not be tidied away", undefined, "Warn"),
		)
		// A verified or expired copy can release bytes even in a workspace with no new uploads.
		yield* sweep
		return "Kept" as const
	}).pipe(
		one.withPermitsIfAvailable(1),
		Effect.map(Option.getOrElse(() => "TooSoon" as const)),
		recovering("backup: it could not be kept in the bucket", "Failed" as const),
	)
}

/** Answers whoever asks for a backup. That it failed is all they are told; why is said where the operator reads. */
export const dumpRoute = <R>(keep: Effect.Effect<Kept, never, R>) =>
	Effect.map(keep, (came) =>
		came === "Kept"
			? HttpServerResponse.text("Kept", { status: 200 })
			: came === "TooSoon"
				? TOO_SOON
				: HttpServerResponse.text("The backup couldn't be kept", { status: 502 }),
	)
