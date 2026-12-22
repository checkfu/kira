import { Backup } from "@kira/board/Backup"
import type { Board } from "@kira/board/Board"
import { asking, REFUSAL_STATUS } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { recovering } from "./Recover.ts"

/**
 * Asks an empty workspace to take the backup its deployer left in its bucket.
 * Anyone may ask; it does something only when the board holds nothing and the
 * bucket, which only the deployment's owner can write to, holds a backup under
 * this key. The backup is deleted once taken.
 */
export const SEED_PATH = "/api/seed"
export const SEED_KEY = "seed/backup.json"

/** What seeding needs of the bucket: to read the backup left there, and to delete it. */
interface SeedBucket<E, R> {
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly text: () => Effect.Effect<string, E, R> } | null, E, R>
	readonly delete: (keys: Array<string>) => Effect.Effect<void, E, R>
}

/** Why the board refuses this, or nothing when it did it. */
const refusalOf = (work: () => void) =>
	Effect.match(asking(work), { onFailure: (refusal) => refusal, onSuccess: () => undefined })

const refusedAs = (refusal: Refused) =>
	HttpServerResponse.text(refusal.message, { status: REFUSAL_STATUS[refusal.tag] })

/** Takes the backup left in the bucket, if the board is empty and one is there. */
export const makeSeedRoute = <E, R>(
	board: Board,
	bucket: SeedBucket<E, R>,
	wake: Effect.Effect<void>,
) =>
	Effect.gen(function* () {
		// anyone may ask, so a workspace that holds something answers before the bucket is read: a
		// backup left there is never read and parsed again for every asker
		const holds = yield* refusalOf(() => board.mustBeEmpty())
		if (holds !== undefined) {
			return refusedAs(holds)
		}
		const left = yield* bucket.get(SEED_KEY)
		if (left === null) {
			return HttpServerResponse.text("Nothing to restore", { status: 404 })
		}
		const backup = Option.getOrUndefined(
			Schema.decodeOption(Schema.fromJsonString(Backup))(yield* left.text()),
		)
		if (backup === undefined) {
			return HttpServerResponse.text("That is not a backup", { status: 400 })
		}
		const at = yield* Clock.currentTimeMillis
		const refused = yield* refusalOf(() => board.seed(backup, at))
		if (refused !== undefined) {
			return refusedAs(refused)
		}
		yield* wake.pipe(recovering("seed: restored, but the clocks could not be woken", undefined))
		// it is restored whether or not the backup left there could be taken away: a workspace that
		// holds something is never restored into again, so one left behind does no harm, and is said
		yield* bucket
			.delete([SEED_KEY])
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
