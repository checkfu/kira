import type { Wanted } from "@kira/board/BlobCopies"
import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { createHash } from "node:crypto"
import type { Clock, NothingDone } from "./Scheduler.ts"

/**
 * Keeps every file's bytes in two buckets, so losing one loses no file. Whichever has them gives them
 * to the other: a new file goes to the second, and after a restore, or when the first bucket was
 * lost, they come back from it. A bucket takes only bytes that hash to what the board says, and doing
 * it again changes nothing.
 */

/** Where whoever deploys kira reads what a restore could not bring back. */
export const RESTORED_KEY = "restore/files.json"
export const RECEIPT_KEY = "restore/receipt.sha256"
/** An older deployment may still be checking files without a digest. */
export type Restoring = true | { readonly backup: string }
/** The most files looked at in one ring of the alarm. */
const AT_ONCE = 20

interface Held {
	readonly size: number
	readonly checksums: { readonly sha256?: ArrayBuffer }
}
export interface CopyBucket<E> {
	readonly head: (key: string) => Effect.Effect<Held | null, E>
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, E> } | null, E>
	readonly put: (
		key: string,
		bytes: Stream.Stream<Uint8Array, E>,
		how: {
			readonly contentLength: number
			readonly sha256: string
			readonly httpMetadata: { readonly contentType: string }
		},
	) => Effect.Effect<unknown, E>
}

const hex = (bytes: ArrayBuffer) =>
	Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("")

/** Objects uploaded without a checksum must be read to tell whether they hold the file. */
const holds = <E>(bucket: CopyBucket<E>, file: Wanted) =>
	Effect.gen(function* () {
		const held = yield* bucket.head(file.blob)
		if (held === null || held.size !== file.size) {
			return false
		}
		if (held.checksums.sha256 !== undefined) {
			return hex(held.checksums.sha256) === file.digest
		}
		const found = yield* bucket.get(file.blob)
		if (found === null) {
			return false
		}
		const hash = yield* Stream.runFold(
			found.body,
			() => createHash("sha256"),
			(hash, bytes) => hash.update(bytes),
		)
		return hash.digest("hex") === file.digest
	})

export const makeFileCopies = <E>(
	board: Pick<Board, "copies">,
	files: CopyBucket<E>,
	copies: CopyBucket<E>,
	/** a restore whose files are still being looked at, and where what came of it is left */
	restore: {
		readonly going: Effect.Effect<Restoring | undefined>
		readonly write: (key: string, text: string) => Effect.Effect<void, NothingDone>
		readonly over: Effect.Effect<void>
	},
) => {
	const give = (from: CopyBucket<E>, to: CopyBucket<E>, file: Wanted) =>
		Effect.gen(function* () {
			const found = yield* from.get(file.blob)
			if (found === null) {
				return "missing" as const
			}
			yield* to.put(file.blob, found.body, {
				contentLength: file.size,
				sha256: file.digest,
				httpMetadata: { contentType: file.kind },
			})
			return "kept" as const
		})
	const look = (file: Wanted) =>
		Effect.gen(function* () {
			const [first, second] = yield* Effect.all([holds(files, file), holds(copies, file)])
			if (first) {
				return second ? "kept" : yield* give(files, copies, file)
			}
			return second ? yield* give(copies, files, file) : "missing"
		}).pipe(
			Effect.catchCause((cause) =>
				Effect.as(Effect.logWarning("files: one could not be copied", cause), "failed" as const),
			),
		)
	const toSay = Effect.map(restore.going, (going) =>
		going && board.copies.count().waiting === 0 ? going : undefined,
	)
	const clock: Clock = {
		name: "copies of files",
		nextDue: (now) => Effect.map(toSay, (say) => (say ? now : board.copies.nextDue())),
		tend: (now) =>
			Effect.gen(function* () {
				yield* Effect.forEach(
					board.copies.due(now, AT_ONCE),
					(file) =>
						Effect.map(look(file), (state) => {
							board.copies.found(file.blob, state, now)
						}),
					{ concurrency: 4, discard: true },
				)
				const ready = yield* toSay
				if (ready !== undefined) {
					const backup = ready === true ? undefined : ready.backup
					const { kept } = board.copies.count()
					const missing = board.copies.lost()
					const report = JSON.stringify({ at: now, backup, kept, missing }, null, "\t")
					if (backup !== undefined && missing.length === 0) {
						// Publish the report last, so even an interrupted command can verify it on retry.
						yield* restore.write(RECEIPT_KEY, createHash("sha256").update(report).digest("hex"))
					}
					yield* restore.write(RESTORED_KEY, report)
					yield* restore.over
				}
			}),
	}
	return { clock }
}
