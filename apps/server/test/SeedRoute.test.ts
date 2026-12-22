import { makeBoard } from "@kira/board/Board"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { SEED_KEY, makeSeedRoute } from "../src/SeedRoute.ts"

const ADA = "ada@example.com"

/** A bucket holding what it is given, by key. */
const bucketOf = (held: Map<string, string>) => ({
	get: (key: string) =>
		Effect.sync(() => {
			const text = held.get(key)
			return text === undefined ? null : { text: () => Effect.succeed(text) }
		}),
	delete: (keys: Array<string>) =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		}),
})

/** A backup of a board with one member and one issue. */
const backupText = () => {
	const from = makeBoard(memory())
	from.people.join(ADA, "Ada", person(ADA, 1))
	from.issues.file({ id: "issue_1", title: "Carried over" }, person(ADA, 2), "k1")
	return JSON.stringify(from.backup())
}

describe("seeding an empty workspace from its bucket", () => {
	it.effect(
		"fails only interrupted imports before waking and leaves the upload to the usual sweep",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const donor = makeBoard(memory())
				const who = person(ADA, 1)
				donor.people.join(ADA, "Ada", who)
				donor.files.begin(
					{ id: "f1", name: "one.png", kind: "image/png", size: 100, digest: "a".repeat(64) },
					"held",
					who,
				)
				donor.imports.start("fresh", "tracker", who, "f1")
				for (const id of ["partial", "complete"]) {
					donor.imports.start(id, "tracker", who)
					donor.imports.confirm(id, {}, [], who)
					donor.imports.progress(id, 4, 7)
				}
				donor.imports.finish("complete", { counts: { issues: 4 } }, 10)
				const board = makeBoard(memory())
				const held = new Map([[SEED_KEY, JSON.stringify(donor.backup())]])
				const states: Array<string> = []
				const seed = makeSeedRoute(
					board,
					bucketOf(held),
					Effect.sync(() => {
						states.push(
							board.imports.existing("fresh").state,
							board.imports.existing("partial").state,
						)
					}),
				)
				assert.strictEqual((yield* seed).status, 200)
				assert.deepStrictEqual(states, ["failed", "failed"])
				for (const id of ["fresh", "partial"]) {
					assert.deepStrictEqual(board.imports.existing(id), {
						...donor.imports.existing(id),
						state: "failed",
						why: "kira no longer holds this import's key. Start it again.",
						endedAt: 100,
					})
				}
				assert.deepStrictEqual(
					board.imports.existing("complete"),
					donor.imports.existing("complete"),
				)
				assert.deepStrictEqual(board.files.sweep(100), [])
				assert.deepStrictEqual(board.files.sweep(3_600_001), ["held"])
				assert.strictEqual((yield* seed).status, 409)
				assert.strictEqual(states.length, 2)
			}),
	)

	it.effect("takes the backup left there, once, and deletes it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const held = new Map([[SEED_KEY, backupText()]])
			const seed = makeSeedRoute(board, bucketOf(held), Effect.void)

			assert.strictEqual((yield* seed).status, 200)
			assert.strictEqual(board.issues.list({}, { take: 10 }).entries[0]?.title, "Carried over")
			assert.isFalse(held.has(SEED_KEY))
			// it holds something now, and is not seeded again
			assert.strictEqual((yield* seed).status, 409)
		}),
	)

	it.effect("says it restored when only taking the backup away failed", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const held = new Map([[SEED_KEY, backupText()]])
			let wakes = 0
			const seed = makeSeedRoute(
				board,
				{
					...bucketOf(held),
					delete: () => Effect.fail("the bucket would not delete"),
				},
				Effect.sync(() => {
					wakes += 1
				}),
			)
			// the workspace was restored: saying it could not be read would be untrue
			assert.strictEqual((yield* seed).status, 200)
			assert.strictEqual(board.issues.list({}, { take: 10 }).entries[0]?.title, "Carried over")
			// the backup is still there, and is not restored into a workspace that now holds something
			assert.isTrue(held.has(SEED_KEY))
			assert.notStrictEqual((yield* seed).status, 200)
			assert.strictEqual(wakes, 1)
			assert.strictEqual(board.issues.list({}, { take: 10 }).entries.length, 1)
		}),
	)

	it.effect("does nothing to a workspace that holds something, and keeps what it holds", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.issues.file({ id: "issue_9", title: "Already here" }, person(ADA, 2), "k9")
			const bucket = bucketOf(new Map([[SEED_KEY, backupText()]]))
			let read = 0
			const seed = makeSeedRoute(
				board,
				{
					...bucket,
					get: (key) => {
						read += 1
						return bucket.get(key)
					},
				},
				Effect.void,
			)

			assert.strictEqual((yield* seed).status, 409)
			// and the backup left there was never read: anyone may ask, as often as they like
			assert.strictEqual(read, 0)
			const titles = board.issues.list({}, { take: 10 }).entries.map((issue) => issue.title)
			assert.deepStrictEqual(titles, ["Already here"])
		}),
	)

	it.effect("refuses what is not a backup, and answers when nothing was left", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const junk = makeSeedRoute(
				board,
				bucketOf(new Map([[SEED_KEY, "{not a backup"]])),
				Effect.void,
			)
			assert.strictEqual((yield* junk).status, 400)
			assert.strictEqual(
				(yield* makeSeedRoute(board, bucketOf(new Map()), Effect.void)).status,
				404,
			)
			assert.deepStrictEqual(board.people.list(), [])
		}),
	)
})
