import { Backup } from "@kira/board/Backup"
import type { Board } from "@kira/board/Board"
import { asking, isRefused, REFUSAL_STATUS, refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { createHash } from "node:crypto"
import { recovering } from "./Recover.ts"

/**
 * Asks an empty workspace to take the backup its deployer left in its bucket.
 * Anyone may ask; it does something only when the board holds nothing and the
 * bucket, which only the deployment's owner can write to, holds a backup under
 * this key. The backup is deleted once taken.
 */
export const SEED_PATH = "/api/seed"
/** Where a backup of one JSON text is left: a person's own, or the workspace's from before they were lines. */
export const SEED_KEY = "seed/backup.json"
/** Where a backup in lines is left, as the workspace keeps its own every day. */
export const SEED_LINES_KEY = "seed/backup.ndjson"

/** What seeding needs of the bucket: to read the backup left there, and to delete it. */
interface SeedBucket<E, R> {
	readonly get: (key: string) => Effect.Effect<
		{
			readonly text: () => Effect.Effect<string, E, R>
			readonly body: Stream.Stream<Uint8Array, E, R>
		} | null,
		E,
		R
	>
	readonly delete: (keys: Array<string>) => Effect.Effect<void, E, R>
	readonly restoring: (state: {
		readonly backup: string
		readonly seeded: true
	}) => Effect.Effect<void>
	/** All that `work` writes to the database, or none of it when it fails; nothing else runs meanwhile. */
	readonly together: <A, F, S>(work: Effect.Effect<A, F, S>) => Effect.Effect<A, F, S>
}

/** Takes the backup left in lines, a line at a time. */
const fromLines = <E, R>(board: Board, bucket: SeedBucket<E, R>, at: number) =>
	Effect.gen(function* () {
		const left = yield* bucket.get(SEED_LINES_KEY)
		if (left === null) {
			return undefined
		}
		const into = board.seeding()
		const digest = createHash("sha256")
		yield* left.body.pipe(
			Stream.decodeText,
			Stream.splitLines,
			Stream.runForEach((line) =>
				asking(() => {
					into.take(line)
					digest.update(line).update("\n")
				}),
			),
		)
		yield* asking(() => into.done(at))
		return { key: SEED_LINES_KEY, backup: digest.digest("hex") }
	})

/** Takes the backup left as one text, the same. */
const fromText = <E, R>(board: Board, bucket: SeedBucket<E, R>, at: number) =>
	Effect.gen(function* () {
		const left = yield* bucket.get(SEED_KEY)
		if (left === null) {
			return undefined
		}
		const text = yield* left.text()
		const backup = Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(Backup))(text))
		yield* asking(() => {
			if (backup === undefined) {
				throw refusal("BadInput", "That is not a backup.")
			}
			board.seed(backup, at)
		})
		return { key: SEED_KEY, backup: createHash("sha256").update(text).digest("hex") }
	})

const refusedAs = (refusal: Refused) =>
	HttpServerResponse.text(refusal.message, { status: REFUSAL_STATUS[refusal.tag] })

const occupied = (board: Board) => Effect.flip(asking(board.mustBeEmpty)).pipe(Effect.option)

export const seedStatus = (board: Board) =>
	Effect.map(occupied(board), (holds) =>
		HttpServerResponse.empty({
			status: Option.isSome(holds) ? REFUSAL_STATUS[holds.value.tag] : 204,
			headers: { "cache-control": "no-store" },
		}),
	)

/** Takes the backup left in the bucket, if the board is empty and one is there. */
export const makeSeedRoute = <E, R>(
	board: Board,
	bucket: SeedBucket<E, R>,
	/** has its clocks start, and its files looked for */
	wake: Effect.Effect<void>,
) =>
	Effect.gen(function* () {
		// anyone may ask, so a workspace that holds something answers before the bucket is read: a
		// backup left there is never read and parsed again for every asker
		const holds = yield* occupied(board)
		if (Option.isSome(holds)) {
			return refusedAs(holds.value)
		}
		const at = yield* Clock.currentTimeMillis
		const seeded = yield* Effect.gen(function* () {
			const taken = (yield* fromLines(board, bucket, at)) ?? (yield* fromText(board, bucket, at))
			if (taken === undefined) {
				return undefined
			}
			// Record what this transaction consumed, even if a second upload replaced the seed.
			board.copies.rememberSeed()
			yield* bucket.restoring({ backup: taken.backup, seeded: true })
			return taken.key
		}).pipe(
			bucket.together,
			Effect.catchIf(isRefused, (refusal) => Effect.succeed(refusal)),
		)
		if (seeded === undefined) {
			return HttpServerResponse.text("Nothing to restore", { status: 404 })
		}
		if (isRefused(seeded)) {
			return refusedAs(seeded)
		}
		yield* wake.pipe(recovering("seed: restored, but the clocks could not be woken", undefined))
		// it is restored whether or not the backup left there could be taken away: a workspace that
		// holds something is never restored into again, so one left behind does no harm, and is said
		yield* bucket
			.delete([seeded])
			.pipe(
				recovering(
					"seed: restored, but the backup left in the bucket could not be deleted",
					undefined,
				),
			)
		return HttpServerResponse.text("Restored", { status: 200 })
	}).pipe(
		recovering(
			"seed: the backup left in the bucket could not be read",
			HttpServerResponse.text("The backup couldn't be read", { status: 502 }),
		),
	)
