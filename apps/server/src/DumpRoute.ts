import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { recovering } from "./Recover.ts"

/**
 * Asks the workspace to leave a backup of itself in its own bucket. Anyone
 * may ask, and is told nothing but that it was kept: the backup goes only to
 * the bucket, which has no public address and only the deployment's owner
 * can read. So whoever deployed Kira can take a backup with nobody signed in,
 * before changing how the board is stored. One a minute at most.
 */
export const DUMP_PATH = "/api/dump"
/** Where backups are left, and nothing else is. */
export const DUMP_PREFIX = "dump/backup-"
/** Where a backup is left: one object for each time it was asked. */
export const dumpKey = (at: number) => `${DUMP_PREFIX}${at}.json`
const APART = 60_000
/**
 * How many backups are kept. Anyone may ask for one, once a minute, so without an end the
 * bucket would grow for as long as someone kept asking. The newest are the ones kept: a
 * deploy reads the newest.
 */
export const DUMPS_KEPT = 30

/** When a backup's key says it was left; none for a key that is not a backup's. */
const leftAt = (key: string): number | undefined => {
	const found = /^dump\/backup-(\d+)\.json$/u.exec(key)?.[1]
	return found === undefined ? undefined : Number(found)
}

/** When the newest backup among these keys was left; before all time when there is none. */
export const newestLeftAt = (keys: ReadonlyArray<string>): number =>
	keys.reduce((newest, key) => Math.max(newest, leftAt(key) ?? newest), Number.NEGATIVE_INFINITY)

const TOO_SOON = HttpServerResponse.text("A backup was kept a moment ago", { status: 429 })

/**
 * The backups to delete: all but the newest `DUMPS_KEPT`, by when each key says it was left.
 * A key under the prefix that is not a backup's is never deleted.
 */
export const dumpsToDrop = (keys: ReadonlyArray<string>): ReadonlyArray<string> =>
	keys
		.flatMap((key) => {
			const at = leftAt(key)
			return at === undefined ? [] : [{ key, at }]
		})
		.toSorted((one, other) => other.at - one.at)
		.slice(DUMPS_KEPT)
		.map(({ key }) => key)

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
export interface DumpBucket<E, R> {
	readonly put: (key: string, text: string) => Effect.Effect<void, E, R>
	/** Every key that starts with `prefix`. */
	readonly list: (prefix: string) => Effect.Effect<ReadonlyArray<string>, E, R>
	readonly delete: (keys: ReadonlyArray<string>) => Effect.Effect<void, E, R>
}

export const makeDumpRoute = <E, R>(board: Board, bucket: DumpBucket<E, R>) => {
	// what this workspace remembers since it last woke: enough to turn most askers away unread
	let last = Number.NEGATIVE_INFINITY
	return Effect.gen(function* () {
		const at = yield* Clock.currentTimeMillis
		if (at - last < APART) {
			return TOO_SOON
		}
		// a workspace just woken remembers nothing, so the bucket says when the newest was left:
		// waking it again and again keeps no more than one a minute
		const keys = yield* bucket
			.list(DUMP_PREFIX)
			.pipe(recovering("backup: the backups kept could not be listed", [], "Warn"))
		last = Math.max(last, newestLeftAt(keys))
		if (at - last < APART) {
			return TOO_SOON
		}
		yield* bucket.put(dumpKey(at), JSON.stringify(board.backup()))
		// only a backup that was kept counts as the last: one that failed may be asked again at once
		last = at
		// the old ones go once the new one is kept; a tidy that fails is logged, and the backup
		// was still kept: the next one tidies again
		const drop = dumpsToDrop([...keys, dumpKey(at)])
		yield* (drop.length === 0 ? Effect.void : bucket.delete(drop)).pipe(
			recovering("backup: the old backups could not be tidied away", undefined, "Warn"),
		)
		return HttpServerResponse.text("Kept", { status: 200 })
	}).pipe(
		// the caller is told only that it failed; why is said where the operator reads
		recovering(
			"backup: it could not be kept in the bucket",
			HttpServerResponse.text("The backup couldn't be kept", { status: 502 }),
		),
	)
}
