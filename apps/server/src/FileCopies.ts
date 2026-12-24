import type { Wanted } from "@kira/board/BlobCopies"
import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import { NothingDone } from "./Scheduler.ts"
import type { Clock } from "./Scheduler.ts"

/**
 * Keeps every file's bytes in two buckets, so losing one loses no file. Whichever has them gives them
 * to the other: a new file goes to the second, and after a restore, or when the first bucket was
 * lost, they come back from it. A bucket takes only bytes that hash to what the board says, and doing
 * it again changes nothing.
 */

/** Where whoever deploys kira reads what a restore could not bring back. */
export const RESTORED_KEY = "restore/files.json"
/** The most files looked at in one ring of the alarm. */
const AT_ONCE = 20

interface Held {
	readonly size: number
	readonly checksums: { readonly sha256?: ArrayBuffer }
}
export interface CopyBucket<E, R> {
	readonly head: (key: string) => Effect.Effect<Held | null, E, R>
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, E> } | null, E, R>
	readonly put: (
		key: string,
		bytes: Stream.Stream<Uint8Array, E>,
		how: {
			readonly contentLength: number
			readonly sha256: string
			readonly httpMetadata: { readonly contentType: string }
		},
	) => Effect.Effect<unknown, E, R>
}

const hex = (bytes: ArrayBuffer) =>
	Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("")

/** Whether a bucket holds these very bytes, by the checksum it took them with. */
const holds = (held: Held | null, { size, digest }: Wanted) =>
	held !== null &&
	held.size === size &&
	(held.checksums.sha256 === undefined || hex(held.checksums.sha256) === digest)

export const makeFileCopies = <E, R>(
	board: Pick<Board, "copies">,
	files: CopyBucket<E, R>,
	copies: CopyBucket<E, R>,
	/** a restore whose files are still being looked at, and where what came of it is left */
	restore: {
		readonly going: Effect.Effect<boolean>
		readonly over: (report: string) => Effect.Effect<void, NothingDone>
	},
) => {
	const give = (from: CopyBucket<E, R>, to: CopyBucket<E, R>, file: Wanted) =>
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
			const [first, second] = yield* Effect.all([files.head(file.blob), copies.head(file.blob)])
			if (holds(first, file)) {
				return holds(second, file) ? "kept" : yield* give(files, copies, file)
			}
			return holds(second, file) ? yield* give(copies, files, file) : "missing"
		}).pipe(
			Effect.catchCause((cause) =>
				Effect.as(Effect.logWarning("files: one could not be copied", cause), "failed" as const),
			),
		)
	/** A restore whose every file has been looked at: what came of it is still to be said. */
	const toSay = Effect.map(restore.going, (going) => going && board.copies.count().waiting === 0)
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
				if (yield* toSay) {
					const { kept } = board.copies.count()
					const missing = board.copies.lost()
					yield* restore.over(JSON.stringify({ at: now, kept, missing }, null, "\t"))
				}
			}),
	}
	return { clock }
}
