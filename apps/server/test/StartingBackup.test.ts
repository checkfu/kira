import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { startFrom } from "../src/StartingBackup.ts"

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
