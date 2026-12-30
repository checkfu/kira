import type { Wanted } from "@kira/board/BlobCopies"
import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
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
export const RECEIPT_KEY = "restore/receipt.sha256"
/** Older restores may lack a digest or the snapshot of their attachments. */
export type Restoring =
	| true
	| { readonly backup: string; readonly seeded?: true; readonly incomplete?: string }
export const FileReport = Schema.fromJsonString(
	Schema.Struct({
		at: Schema.Int,
		backup: Schema.optionalKey(Schema.String),
		kept: Schema.Int,
		missing: Schema.Array(Schema.Struct({ name: Schema.String, blob: Schema.String })),
	}),
)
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
		readonly next: (state: Restoring | undefined) => Effect.Effect<void>
		readonly together: (work: Effect.Effect<void>) => Effect.Effect<void>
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
	/** Recheck the exact blobs in the original report. Unrelated uploads and purges change the totals. */
	const repaired = (digest: string) =>
		Effect.gen(function* () {
			const previous = yield* files.get(RESTORED_KEY)
			if (previous === null) {
				return undefined
			}
			const text = yield* previous.body.pipe(Stream.decodeText, Stream.mkString)
			if (createHash("sha256").update(text).digest("hex") !== digest) {
				return undefined
			}
			const report = yield* Schema.decodeEffect(FileReport)(text)
			const blobs = [...new Set(report.missing.map((file) => file.blob))]
			return board.copies.allKept(blobs) ? report.kept + blobs.length : undefined
		}).pipe(
			Effect.mapError(() => new NothingDone({ why: "the prior restore report could not be read" })),
		)
	const finish = restore.together(
		Effect.andThen(restore.next(undefined), Effect.sync(board.copies.forgetSeed)),
	)
	const toSay = Effect.map(restore.going, (going) => {
		if (going === undefined) {
			return undefined
		}
		const which = going !== true && going.seeded ? "seed" : "workspace"
		const { waiting, missing, kept, gone } =
			which === "seed" ? board.copies.seedCounts() : { ...board.copies.count(), gone: 0 }
		if (going !== true && going.incomplete !== undefined) {
			// No alarm can repair a purged blob. Leave the incomplete report in place.
			if (gone > 0) {
				return "purged"
			}
			if (missing > 0) {
				return undefined
			}
		}
		return waiting === 0 ? ({ going, which, kept, gone } as const) : undefined
	})
	const clock: Clock = {
		name: "copies of files",
		nextDue: (now) => Effect.map(toSay, (say) => (say ? now : board.copies.nextDue())),
		tend: (now) =>
			Effect.gen(function* () {
				yield* Effect.acquireUseRelease(
					Effect.sync(() => board.copies.start(now, AT_ONCE)),
					({ files }) =>
						Effect.forEach(
							files,
							(file) =>
								Effect.map(look(file), (state) => {
									board.copies.found(file.blob, state, now)
								}),
							{ concurrency: 4, discard: true },
						),
					({ close }) => Effect.sync(close),
				)
				const ready = yield* toSay
				if (ready === "purged") {
					return yield* finish
				}
				if (ready !== undefined) {
					const { going, which } = ready
					const backup = going === true ? undefined : going.backup
					const incomplete = going === true ? undefined : going.incomplete
					const kept = incomplete === undefined ? ready.kept : yield* repaired(incomplete)
					if (kept === undefined) {
						return yield* finish
					}
					const missing = incomplete === undefined ? board.copies.lost(which) : []
					const report = JSON.stringify({ at: now, backup, kept, missing }, null, "\t")
					const digest = createHash("sha256").update(report).digest("hex")
					if (backup !== undefined && missing.length === 0) {
						// Publish the report last, so even an interrupted command can verify it on retry.
						yield* restore.write(RECEIPT_KEY, digest)
					}
					yield* restore.write(RESTORED_KEY, report)
					if (going !== true && missing.length > 0 && ready.gone === 0) {
						yield* restore.next({ ...going, incomplete: digest })
					} else {
						yield* finish
					}
				}
			}),
	}
	return { clock }
}
