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
/** Where a backup is left: one object for each time it was asked. */
export const dumpKey = (at: number) => `dump/backup-${at}.json`
const APART = 60_000

/** What leaving a backup needs of the bucket: to keep text under a key. */
export interface DumpBucket<E, R> {
	readonly put: (key: string, text: string) => Effect.Effect<void, E, R>
}

export const makeDumpRoute = <E, R>(board: Board, bucket: DumpBucket<E, R>) => {
	let last = Number.NEGATIVE_INFINITY
	return Effect.gen(function* () {
		const at = yield* Clock.currentTimeMillis
		if (at - last < APART) {
			return HttpServerResponse.text("A backup was kept a moment ago", { status: 429 })
		}
		yield* bucket.put(dumpKey(at), JSON.stringify(board.backup()))
		// only a backup that was kept counts as the last: one that failed may be asked again at once
		last = at
		return HttpServerResponse.text("Kept", { status: 200 })
	}).pipe(
		// the caller is told only that it failed; why is said where the operator reads
		recovering(
			"backup: it could not be kept in the bucket",
			HttpServerResponse.text("The backup couldn't be kept", { status: 502 }),
		),
	)
}
