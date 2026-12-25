import { makeBoard } from "@kira/board/Board"
import { migrate, stepsDone } from "@kira/board/Sql"
import { MIGRATIONS } from "@kira/board/Tables"
import { DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import { Effect, Fiber, Logger } from "effect"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "@effect/vitest"
import { memory, unmigrated } from "../../../packages/board/test/sqlite.ts"
import { keepBookmark, warnOfSize } from "../src/Recovery.ts"

// KIR-539. Where a workspace's database stood before an upgrade, noted in its bucket.

/** A bucket that keeps what is put in it, and an object that stands at `mark`. */
const store = (current: () => Promise<string>) => {
	const kept = new Map<string, string>()
	return {
		kept,
		current,
		put: (key: string, text: string) => Effect.sync(() => void kept.set(key, text)),
	}
}

describe("a bookmark before an upgrade", () => {
	it.effect("is noted only when there are steps to run on a workspace that holds something", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			let asked = 0
			const kept = store(() => {
				asked += 1
				return Promise.resolve("mark-1")
			})
			yield* keepBookmark({ from: 0, to: 150 }, kept)
			yield* keepBookmark({ from: 150, to: 150 }, kept)
			assert.deepStrictEqual([asked, [...kept.kept]], [0, []])
			yield* keepBookmark({ from: 149, to: 150 }, kept)
			assert.deepStrictEqual([...kept.kept], [["bookmarks/1000-before-step-149.txt", "mark-1"]])
		}),
	)

	it.effect("never stops an upgrade: not where there are none, nor when the platform is slow", () =>
		Effect.gen(function* () {
			const none = store(() => Promise.reject(new Error("not supported here")))
			yield* keepBookmark({ from: 1, to: 2 }, none)
			assert.deepStrictEqual([...none.kept], [])

			const slow = store(() => Promise.withResolvers<string>().promise)
			const upgrade = yield* Effect.forkChild(keepBookmark({ from: 1, to: 2 }, slow))
			yield* TestClock.adjust("6 seconds")
			yield* Fiber.join(upgrade)
			assert.deepStrictEqual([...slow.kept], [])
		}),
	)
})

describe("the steps a workspace has still to run, as the workspace reads them before opening", () => {
	it.effect(
		"are none for a new database, some for one an older version left, and none once opened",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(2000)
				const kept = store(() => Promise.resolve("mark-9"))
				// new: nothing to go back to
				const fresh = unmigrated()
				assert.strictEqual(stepsDone(fresh), 0)
				yield* keepBookmark({ from: stepsDone(fresh), to: MIGRATIONS.length }, kept)
				assert.deepStrictEqual([...kept.kept], [])
				// one that stopped at an earlier step: the bookmark names the step it had reached
				const older = unmigrated()
				migrate(older, MIGRATIONS.slice(0, MIGRATIONS.length - 2))
				assert.strictEqual(stepsDone(older), MIGRATIONS.length - 2)
				yield* keepBookmark({ from: stepsDone(older), to: MIGRATIONS.length }, kept)
				assert.deepStrictEqual(
					[...kept.kept],
					[[`bookmarks/2000-before-step-${MIGRATIONS.length - 2}.txt`, "mark-9"]],
				)
				// opening it runs the rest, so the next opening has nothing to note
				makeBoard(older)
				assert.strictEqual(stepsDone(older), MIGRATIONS.length)
				const again = store(() => Promise.resolve("mark-10"))
				yield* keepBookmark({ from: stepsDone(older), to: MIGRATIONS.length }, again)
				assert.deepStrictEqual([...again.kept], [])
			}),
	)
})

describe("the database's size, said when the workspace wakes", () => {
	/** What a log of warnings holds after the work. */
	const warned = (bytes: number) =>
		Effect.gen(function* () {
			const lines: Array<string> = []
			yield* warnOfSize(bytes).pipe(
				Effect.provide(
					Logger.layer([
						Logger.make(({ logLevel, message }) => {
							lines.push(`${logLevel} ${JSON.stringify(message)}`)
						}),
					]),
				),
			)
			return lines
		})

	it.effect("is a warning from half of what it may hold, and nothing below", () =>
		Effect.gen(function* () {
			assert.strictEqual(DATABASE_WARNS, 5 * 1024 ** 3)
			assert.deepStrictEqual(yield* warned(0), [])
			assert.deepStrictEqual(yield* warned(DATABASE_WARNS - 1), [])
			const at = yield* warned(DATABASE_WARNS)
			assert.strictEqual(at.length, 1)
			assert.include(at.join(""), "Warn")
			assert.include(at.join(""), String(DATABASE_WARNS))
			assert.include(at.join(""), String(DATABASE_MOST))
			assert.strictEqual((yield* warned(DATABASE_MOST)).length, 1)
		}),
	)

	it("is read by the board as the platform gives it, null where it doesn't", () => {
		const files = { kept: 0, waiting: 0, missing: 0 }
		assert.deepStrictEqual(makeBoard(memory(), undefined, { bytes: () => 4096 }).size(), {
			bytes: 4096,
			backup: null,
			files,
		})
		assert.deepStrictEqual(makeBoard(memory()).size(), {
			bytes: null,
			backup: null,
			files,
		})
	})
})
