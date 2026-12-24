import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import { againAfter } from "./Backoff.ts"
import type { BackupRecord } from "./BackupRecord.ts"
import type { makeBackupKeeping } from "./DumpRoute.ts"
import type { Clock } from "./Scheduler.ts"

const DAY = 86_400_000
/** How long until a backup that failed is tried again; each next waits twice as long, to an hour. */
const AGAIN_AFTER = 60_000

/**
 * The clock that leaves a backup every day: a day after the last one kept, whoever asked for it. One
 * that failed is tried again soon and then less and less. One that ended the object is tried again a
 * day later, not sooner: a workspace too large to back up must not be taken down every minute for it.
 * After a day of trying the workspace's owner is told once; the next backup kept takes that back.
 */
export const backupClock = (
	board: Board,
	record: Pick<BackupRecord, "now">,
	keep: ReturnType<typeof makeBackupKeeping<never, never>>,
	told: Effect.Effect<void>,
): Clock => ({
	name: "nightly backup",
	nextDue: () =>
		Effect.sync(() => {
			// nobody has joined: there is nothing to keep yet
			if (board.people.list().length === 0) {
				return null
			}
			const { last, trying } = record.now()
			if (trying === null) {
				return last === null ? 0 : last.at + DAY
			}
			return trying.at + (trying.ended ? againAfter(AGAIN_AFTER, trying.failures) : DAY)
		}),
	tend: (now) =>
		Effect.gen(function* () {
			const { trying } = record.now()
			const owner = board.people.list().find((person) => person.owner)
			// said before it is tried: a try that ends the object says nothing after
			if (trying !== null && now - trying.since >= DAY && owner !== undefined) {
				board.notices.fromBackup(
					{ person: owner.email, since: trying.since },
					board.size().bytes,
					now,
				)
				board.beat()
			}
			if ((yield* keep) === "Kept") {
				board.notices.backedUp()
				board.beat()
			}
			yield* told
		}),
})
