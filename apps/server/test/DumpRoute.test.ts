import { Backup } from "@kira/board/Backup"
import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { DatabaseSync } from "node:sqlite"
import { makeDumpRoute } from "../src/DumpRoute.ts"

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

describe("leaving a backup in the workspace's own bucket", () => {
	it.effect("keeps a whole backup there and tells the caller nothing of it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.issues.file({ id: "issue_1", title: "Kept safe" }, person(ADA, 2), "k1")
			const held = new Map<string, string>()
			const dump = makeDumpRoute(board, {
				put: (key, text) => Effect.sync(() => void held.set(key, text)),
			})

			const answer = yield* dump
			assert.strictEqual(answer.status, 200)
			const [[key, text] = ["", ""]] = [...held]
			assert.isTrue(key.startsWith("dump/backup-"))
			// what was kept restores into an empty board
			const fresh = makeBoard(memory())
			fresh.restore(yield* Schema.decodeEffect(Schema.fromJsonString(Backup))(text))
			assert.strictEqual(fresh.issues.list({}, { take: 5 }).entries[0]?.title, "Kept safe")

			// asked again at once, it keeps nothing more; a minute on, it does
			assert.strictEqual((yield* dump).status, 429)
			assert.strictEqual(held.size, 1)
			yield* TestClock.adjust("61 seconds")
			assert.strictEqual((yield* dump).status, 200)
			assert.strictEqual(held.size, 2)
		}),
	)

	it.effect(
		"says so when the bucket cannot keep it, logs why, and may be asked again at once",
		() =>
			Effect.gen(function* () {
				let full = true
				const held = new Map<string, string>()
				const dump = makeDumpRoute(makeBoard(memory()), {
					put: (key, text) =>
						full ? Effect.fail("the bucket is full") : Effect.sync(() => void held.set(key, text)),
				})
				const logged: Array<string> = []
				const answer = yield* dump.pipe(
					Effect.provide(
						Logger.layer([
							Logger.make(
								({ message, cause }) =>
									void logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`),
							),
						]),
					),
				)
				assert.strictEqual(answer.status, 502)
				// why is in the log, not in the answer
				assert.isTrue(
					logged.some((line) => line.includes("the bucket is full")),
					logged.join("\n"),
				)
				// a backup that was not kept does not start the minute's wait
				full = false
				assert.strictEqual((yield* dump).status, 200)
				assert.strictEqual(held.size, 1)
			}),
	)
})
