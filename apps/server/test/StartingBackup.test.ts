import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as PlatformError from "effect/PlatformError"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { startFrom, startingBackupText } from "../src/StartingBackup.ts"

const ADA = "ada@example.com"

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** A backup of a board with one member and one issue. */
const backupText = () => {
	const from = makeBoard(memory())
	from.people.join(ADA, "Ada", person(ADA, 1))
	from.issues.file({ id: "issue_1", title: "Carried over" }, person(ADA, 2), "k1")
	return JSON.stringify(from.backup())
}

/** The most one string of a child process's environment takes on Linux. */
const ONE_STRING_MOST = 128 * 1024

/** A backup past what one string of the environment takes: three issues said at length. */
const longBackupText = () => {
	const from = makeBoard(memory())
	from.people.join(ADA, "Ada", person(ADA, 1))
	for (const n of [1, 2, 3]) {
		from.issues.file(
			{
				id: `issue_${n}`,
				title: `Carried over ${n}`,
				// 14 characters each time: three of these go well past the most, together
				description: "A thing to do. ".repeat(4e3),
			},
			person(ADA, 2 + n),
			`k${n}`,
		)
	}
	return JSON.stringify(from.backup())
}

/**
 * The files of this machine as far as the stack reads one: the real file, whole, and a file that
 * is not there refused as the platform's own files refuse one.
 */
const files = FileSystem.layerNoop({
	readFileString: (path) =>
		existsSync(path)
			? Effect.sync(() => readFileSync(path, "utf8"))
			: Effect.fail(
					PlatformError.systemError({
						_tag: "NotFound",
						module: "FileSystem",
						method: "readFileString",
						pathOrDescriptor: path,
						syscall: "open",
					}),
				),
})

/** What the stack says as a local run's starting backup, read from exactly these settings. */
const readStarting = (settings: Record<string, string | undefined>) =>
	startingBackupText.pipe(
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(settings)),
		Effect.provide(files),
	)

describe("a local run's workspace starting from a backup", () => {
	it.effect("takes the backup while it holds nothing, and never again", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			assert.strictEqual(yield* startFrom(board, backupText()), "Taken")
			assert.strictEqual(board.issues.list({}, { take: 10 }).entries[0]?.title, "Carried over")
			// the next start of the object finds it holding something
			assert.strictEqual(yield* startFrom(board, backupText()), "Holds")
		}),
	)

	it.effect("does nothing without a backup, and says so for text that is none", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			assert.strictEqual(yield* startFrom(board, undefined), "None")
			assert.strictEqual(yield* startFrom(board, ""), "None")
			assert.strictEqual(yield* startFrom(board, "{not a backup"), "Unreadable")
			assert.isTrue(board.people.claiming())
		}),
	)
})

describe("the backup the stack hands a local run", () => {
	it.effect("is read whole from the file a setting names, when none is said as text", () =>
		Effect.gen(function* () {
			const text = longBackupText()
			// past what one string of the environment takes, which is why it comes as a file
			assert.isAbove(Buffer.byteLength(text), ONE_STRING_MOST)
			const path = join(mkdtempSync(join(tmpdir(), "kira-starting-")), "backup.json")
			writeFileSync(path, text)
			assert.strictEqual(yield* readStarting({ KIRA_STARTING_BACKUP_FILE: path }), text)
			// and the workspace takes it, as it takes one said as text
			const board = makeBoard(memory())
			assert.strictEqual(
				yield* startFrom(board, yield* readStarting({ KIRA_STARTING_BACKUP_FILE: path })),
				"Taken",
			)
			assert.strictEqual(board.issues.list({}, { take: 10 }).entries.length, 3)
		}),
	)

	it.effect("is the text of the setting when both are given, and nothing when neither is", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* readStarting({ KIRA_STARTING_BACKUP: "{said as text" }),
				"{said as text",
			)
			assert.strictEqual(yield* readStarting({}), "")
		}),
	)

	it.effect(
		"stops the stack, as a setting that could not be read, when the file is not there",
		() =>
			Effect.gen(function* () {
				const failed = yield* readStarting({
					KIRA_STARTING_BACKUP_FILE: "/nowhere/starting-backup.json",
				}).pipe(Effect.flip)
				assert.strictEqual(failed._tag, "ConfigError")
				assert.match(failed.message, /KIRA_STARTING_BACKUP_FILE/u)
			}),
	)
})
