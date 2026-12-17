import { Backup } from "@kira/board/Backup"
import type { Board } from "@kira/board/Board"
import { asking } from "@kira/board/Refused"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as ConfigProvider from "effect/ConfigProvider"
import { recovering } from "./Recover.ts"

/**
 * The backup a local run's workspace starts from, as the one text the workspace reads it from: how
 * the look and goldens stages hold their scenes. The stack says it only for a local run, from
 * `KIRA_STARTING_BACKUP`, or from the file `KIRA_STARTING_BACKUP_FILE` names when the backup is
 * too long for a setting (a child process takes at most 128 KiB in any one string of its
 * environment on Linux, and a stage of many scenes goes past it); a deployment has none, and its
 * workspace is filled only by its deployer leaving a backup in the bucket (SeedRoute.ts).
 */
export const STARTING_BACKUP_KEY = "KIRA_STARTING_BACKUP"
export const STARTING_BACKUP_FILE_KEY = "KIRA_STARTING_BACKUP_FILE"

/**
 * The backup the stack hands a local run: said as text, or read whole from the file named; ""
 * when neither is set. A file that cannot be read is a setting that could not be read.
 */
export const startingBackupText: Effect.Effect<string, Config.ConfigError, FileSystem.FileSystem> =
	Effect.gen(function* () {
		// a blank value is a setting left empty, not a backup: it is none
		const said = yield* Config.option(Config.String(STARTING_BACKUP_KEY))
		if (Option.isSome(said) && said.value !== "") {
			return said.value
		}
		const named = yield* Config.option(Config.String(STARTING_BACKUP_FILE_KEY))
		if (Option.isNone(named) || named.value === "") {
			return ""
		}
		const files = yield* FileSystem.FileSystem
		return yield* files.readFileString(named.value).pipe(
			Effect.catchTag("PlatformError", (error) =>
				Effect.fail(
					new Config.ConfigError(
						new ConfigProvider.SourceError({
							message: `Could not read the starting backup at ${named.value} (${STARTING_BACKUP_FILE_KEY}): ${String(error)}`,
							cause: error,
						}),
					),
				),
			),
		)
	})

/** What came of the setting: nothing set, a workspace that held something already, or the backup taken. */
type Started = "None" | "Holds" | "Unreadable" | "Taken"

/** Puts the setting's backup into the workspace when it is empty, as its first act; not otherwise. */
export const startFrom = (board: Board, text: string | undefined): Effect.Effect<Started> =>
	Effect.gen(function* () {
		if (text === undefined || text === "") {
			return "None"
		}
		const holds = yield* Effect.isFailure(asking(() => board.mustBeEmpty()))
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
