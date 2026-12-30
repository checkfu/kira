import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import { TestClock } from "effect/testing"
import {
	DAILY_FOR,
	DUMPS_NEWEST,
	HOURLY_FOR,
	dumpRoute,
	keysUnder,
	makeBackupKeeping,
} from "../src/DumpRoute.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { readBackupRecord } from "../src/BackupRecord.ts"
import { NO_SECOND, recordStore, writing } from "./Backups.ts"

const ADA = "ada@example.com"
/** Where a backup left at this moment is kept in the bucket. */
const dumpKey = (at: number) => `dump/backup-${at}.ndjson`
/** The same, of one left before they were lines. */
const olderKey = (at: number) => `dump/backup-${at}.json`
const HOUR = 3_600_000
const DAY = 86_400_000

/** A bucket in memory, as the route needs one. */
const bucketOf = (held: Map<string, string>) => ({
	write: writing((key, text): Effect.Effect<number, string> =>
		Effect.sync(() => {
			held.set(key, text)
			return text.length
		}),
	),
	list: (prefix: string): Effect.Effect<ReadonlyArray<string>, string> =>
		Effect.sync(() => [...held.keys()].filter((key) => key.startsWith(prefix))),
	delete: (keys: ReadonlyArray<string>): Effect.Effect<void, string> =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		}),
	second: NO_SECOND,
})

/** The route of a workspace that has just woken. */
const makeDumpRoute = <E, R>(
	board: Parameters<typeof makeBackupKeeping<E, R>>[0],
	bucket: Parameters<typeof makeBackupKeeping<E, R>>[1],
) => dumpRoute(makeBackupKeeping(board, bucket, Effect.runSync(readBackupRecord(recordStore()))))

describe("the backups a workspace keeps", () => {
	it.effect("keeps both sets of older backups when the new one disappears before copying", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("40 days")
			const first = new Map(
				Array.from({ length: DUMPS_NEWEST }, (_, i) => [dumpKey(i * DAY), "old"] as const),
			)
			const second = new Map(first)
			const before = new Map(first)
			const record = yield* readBackupRecord(recordStore())
			const run = dumpRoute(
				makeBackupKeeping(
					makeBoard(memory()),
					{
						...bucketOf(first),
						second: {
							...bucketOf(second),
							copy: (key) =>
								Effect.sync(() => {
									first.delete(key)
									return false
								}),
						},
					},
					record,
				),
			)
			const answer = yield* run
			assert.deepStrictEqual(first, before)
			assert.deepStrictEqual(second, before)
			assert.strictEqual(answer.status, 502)
			assert.isNull(record.now().last)
			assert.strictEqual(record.now().trying?.failures, 1)
		}),
	)

	it.effect("keeps the primary backup when only the second bucket refuses the copy", () =>
		Effect.gen(function* () {
			const first = new Map<string, string>()
			const second = new Map([[olderKey(0), "old"]])
			const record = yield* readBackupRecord(recordStore())
			const board = makeBoard(memory(), undefined, { backedUp: () => record.now().last })
			const run = dumpRoute(
				makeBackupKeeping(
					board,
					{
						...bucketOf(first),
						second: {
							...bucketOf(second),
							copy: () => Effect.fail("second unavailable"),
						},
					},
					record,
				),
			)
			assert.strictEqual((yield* run).status, 200)
			assert.strictEqual(first.size, 1)
			assert.strictEqual(second.get(olderKey(0)), "old")
			assert.isNull(board.size().backup?.secondAt)
		}),
	)

	it.effect("records a confirmed copy even when the second bucket cannot drop old backups", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("40 days")
			const record = yield* readBackupRecord(recordStore())
			const first = new Map<string, string>()
			const second = new Map<string, string>(
				Array.from({ length: DUMPS_NEWEST }, (_, i) => [dumpKey(i * DAY), "old"] as const),
			)
			let tried = false
			const run = makeBackupKeeping(
				makeBoard(memory()),
				{
					...bucketOf(first),
					second: {
						...bucketOf(second),
						copy: (key) =>
							Effect.sync(() => {
								second.set(key, first.get(key) ?? "")
								return true
							}),
						delete: () => {
							tried = true
							return Effect.fail("cleanup failed")
						},
					},
				},
				record,
			)
			assert.strictEqual(yield* run, "Kept")
			assert.isTrue(tried)
			assert.strictEqual(record.now().last?.secondAt, 40 * DAY)
		}),
	)

	it.effect(
		"keeps the newest, and the first of each hour and day: a stranger asking every minute pushes out none of the ones from before",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				const start = 4 * DAY
				// one from each of three days before, an upload that is no backup, and a key under
				// the prefix that is none
				const before = [start - 2.5 * DAY, start - 1.5 * DAY, start - 0.5 * DAY].map(olderKey)
				const held = new Map<string, string>([
					["files/picture.png", "bytes"],
					["dump/backup-notes.txt", "kept by hand"],
					...before.map((key) => [key, "{}"] as const),
				])
				yield* TestClock.adjust("4 days")
				const dump = makeDumpRoute(board, bucketOf(held))
				// two hours of asking, once a minute
				let last = start
				for (let asked = 0; asked < 120; asked += 1) {
					last = start + asked * 61_000
					assert.strictEqual((yield* dump).status, 200)
					yield* TestClock.adjust("61 seconds")
				}
				for (const key of before) {
					assert.isTrue(held.has(key), `${key} went`)
				}
				// the one just kept is there: a deploy reads the newest
				assert.isTrue(held.has(dumpKey(last)))
				const backups = [...held.keys()].filter((key) => key.endsWith("json"))
				assert.isAtMost(backups.length, DUMPS_NEWEST + HOURLY_FOR / HOUR + DAILY_FOR / DAY)
				// and the asking did tidy: far fewer are held than were left
				assert.isBelow(backups.length, 120)
				assert.isTrue(held.has("files/picture.png"))
				assert.isTrue(held.has("dump/backup-notes.txt"))
			}),
	)

	it.effect("still keeps one when the bucket cannot say what it holds, and logs it", () =>
		Effect.gen(function* () {
			const held = new Map<string, string>()
			const logged: Array<string> = []
			const dump = makeDumpRoute(makeBoard(memory()), {
				...bucketOf(held),
				list: () => Effect.fail("the bucket cannot list"),
			})
			const answer = yield* dump.pipe(
				Effect.provide(
					Logger.layer([Logger.make(({ message }) => void logged.push(JSON.stringify(message)))]),
				),
			)
			assert.strictEqual(answer.status, 200)
			assert.strictEqual(held.size, 1)
			assert.isTrue(logged.some((line) => line.includes("could not be listed")))
		}),
	)

	it.effect(
		"a workspace just woken goes by the newest backup in its bucket: one a minute still",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const held = new Map<string, string>()
				yield* TestClock.adjust("1 hour")
				assert.strictEqual((yield* makeDumpRoute(board, bucketOf(held))).status, 200)
				// woken afresh half a minute later, as after a deploy or a sleep: it remembers nothing
				yield* TestClock.adjust("30 seconds")
				const woken = makeDumpRoute(board, bucketOf(held))
				assert.strictEqual((yield* woken).status, 429)
				assert.strictEqual(held.size, 1)
				yield* TestClock.adjust("31 seconds")
				assert.strictEqual((yield* woken).status, 200)
				assert.strictEqual(held.size, 2)
			}),
	)

	/** The backups of these moments (ms) that are gone from the bucket once it has kept one more at `now`. */
	const tidied = (held: ReadonlyArray<number>, now: number) =>
		Effect.gen(function* () {
			const kept = new Map(held.map((at) => [dumpKey(at), "{}"] as const))
			yield* TestClock.setTime(now)
			assert.strictEqual((yield* makeDumpRoute(makeBoard(memory()), bucketOf(kept))).status, 200)
			return held.filter((at) => !kept.has(dumpKey(at)))
		})
	const MINUTE = 60_000

	it.effect("orders by when each was left, not by its name", () =>
		Effect.gen(function* () {
			// as text "backup-960000" sorts after "backup-1080000": the newest by time are kept all the same,
			// and the oldest, the first of its hour and day
			const at = (index: number) => index * 2 * MINUTE
			const held = Array.from({ length: DUMPS_NEWEST + 1 }, (_, index) => at(index + 8))
			assert.deepStrictEqual(yield* tidied(held, at(DUMPS_NEWEST + 9)), [at(9)])
		}),
	)

	it.effect("lets a backup go once it is older than a day's keeping", () =>
		Effect.gen(function* () {
			// two held, and the one kept now: all are among the newest, so none goes
			assert.deepStrictEqual(yield* tidied([0, DAILY_FOR + MINUTE], DAILY_FOR + 2 * MINUTE), [])
			// nine more push both out of the newest: the old one has aged out, and the other stays as
			// the first of its hour and day
			const later = Array.from(
				{ length: DUMPS_NEWEST - 1 },
				(_, index) => DAILY_FOR + (index + 2) * MINUTE,
			)
			assert.deepStrictEqual(
				yield* tidied([0, DAILY_FOR + MINUTE, ...later], DAILY_FOR + (DUMPS_NEWEST + 1) * MINUTE),
				[0],
			)
		}),
	)

	it.effect("reads every page of a bucket's keys", () =>
		Effect.gen(function* () {
			const pages = [
				{ objects: [{ key: "dump/a" }], truncated: true, cursor: "next" },
				{ objects: [{ key: "dump/b" }], truncated: false },
			]
			const asked: Array<string | undefined> = []
			const keys = yield* keysUnder((options) => {
				asked.push(options.cursor)
				return Effect.succeed(pages[asked.length - 1] ?? { objects: [], truncated: false })
			}, "dump/")
			assert.deepStrictEqual(keys, ["dump/a", "dump/b"])
			assert.deepStrictEqual(asked, [undefined, "next"])
		}),
	)
})

describe("leaving a backup in the workspace's own bucket", () => {
	it.effect("keeps a whole backup there and tells the caller nothing of it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.issues.file({ id: "issue_1", title: "Kept safe" }, person(ADA, 2), "k1")
			const held = new Map<string, string>()
			const dump = makeDumpRoute(board, bucketOf(held))

			const answer = yield* dump
			assert.strictEqual(answer.status, 200)
			const [[key, text] = ["", ""]] = [...held]
			assert.isTrue(key.startsWith("dump/backup-"))
			// what was kept restores into an empty board
			const fresh = makeBoard(memory())
			const into = fresh.seeding()
			for (const line of text.split("\n").slice(0, -1)) {
				into.take(line)
			}
			into.done(0)
			assert.strictEqual(fresh.issues.list({}, { take: 5 }).entries[0]?.title, "Kept safe")

			// asked again at once, it keeps nothing more; a minute on, it does
			assert.strictEqual((yield* dump).status, 429)
			assert.strictEqual(held.size, 1)
			yield* TestClock.adjust("61 seconds")
			assert.strictEqual((yield* dump).status, 200)
			assert.strictEqual(held.size, 2)
		}),
	)

	it.effect("builds one backup however many ask at once", () =>
		Effect.gen(function* () {
			const held = new Map<string, string>()
			const bucket = bucketOf(held)
			let puts = 0
			// a bucket takes a while to answer, and the workspace hears others meanwhile
			const dump = makeDumpRoute(makeBoard(memory()), {
				...bucket,
				list: (prefix) => Effect.andThen(Effect.yieldNow, bucket.list(prefix)),
				write: (key, next) => {
					puts += 1
					return Effect.andThen(Effect.yieldNow, bucket.write(key, next))
				},
			})
			const answers = yield* Effect.all(
				Array.from({ length: 25 }, () => dump),
				{ concurrency: "unbounded" },
			)
			assert.strictEqual(puts, 1)
			assert.deepStrictEqual(
				answers.map(({ status }) => status).toSorted((one, other) => one - other),
				[200, ...Array.from({ length: 24 }, () => 429)],
			)
		}),
	)

	it.effect(
		"says so when the bucket cannot keep it, logs why, and may be asked again a minute later",
		() =>
			Effect.gen(function* () {
				let full = true
				const held = new Map<string, string>()
				const dump = makeDumpRoute(makeBoard(memory()), {
					...bucketOf(held),
					write: (key, next) =>
						full ? Effect.fail("the bucket is full") : bucketOf(held).write(key, next),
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
				// one that failed waits its minute as well: the workspace is not built again at once
				full = false
				assert.strictEqual((yield* dump).status, 429)
				assert.strictEqual(held.size, 0)
				yield* TestClock.adjust("61 seconds")
				assert.strictEqual((yield* dump).status, 200)
				assert.strictEqual(held.size, 1)
			}),
	)
})
