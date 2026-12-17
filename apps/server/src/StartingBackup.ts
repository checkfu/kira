import { Backup } from "@kira/board/Backup"
import type { Board } from "@kira/board/Board"
import { asking } from "@kira/board/Refused"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { recovering } from "./Recover.ts"

/**
 * The backup a local run's workspace starts from, as the one text the workspace reads it from: how
 * the look and goldens stages hold their scenes. The stack says it only for a local run, from
 * `KIRA_STARTING_BACKUP`; a deployment has none, and its workspace is filled only by its deployer
 * leaving a backup in the bucket (SeedRoute.ts).
 */
export const STARTING_BACKUP_KEY = "KIRA_STARTING_BACKUP"

/** What came of the setting: nothing set, a workspace that held something already, or the backup taken. */
type Started = "None" | "Holds" | "Unreadable" | "Taken"

/** Puts the setting's backup into the workspace when it is empty, as its first act; not otherwise. */
export const startFrom = (board: Board, text: string | undefined): Effect.Effect<Started> =>
	Effect.gen(function* () {
		if (text === undefined || text === "") {
			return "None"
		}
		const holds = yield* Effect.match(
			asking(() => board.mustBeEmpty()),
			{ onFailure: () => true, onSuccess: () => false },
		)
		if (holds) {
			return "Holds"
		}
		const backup = Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(Backup))(text))
		if (backup === undefined) {
			yield* Effect.logError("the starting backup is not a backup")
			return "Unreadable"
		}
		board.restore(backup)
		return "Taken"
	}).pipe(recovering("the starting backup could not be taken", "Unreadable" as const))
