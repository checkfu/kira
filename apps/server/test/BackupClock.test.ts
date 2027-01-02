import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import { backupClock } from "../src/BackupClock.ts"
import { readBackupRecord, readGoing } from "../src/BackupRecord.ts"
import { makeBackupKeeping } from "../src/DumpRoute.ts"
import type { Alarm } from "../src/Scheduler.ts"
import { Board, Pulse } from "../src/Services.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import { NO_PUSHES, NO_SECOND, NO_THUMBS, recordStore, writing } from "./Backups.ts"

// The workspace's own clocks over a bucket and an alarm in memory: time goes on, the alarm rings as
// the object's does, and what the bucket holds is what a person would find there.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const START = Date.UTC(2026, 11, 14)

/** What the bucket does with a backup: keeps it, says no, or the object ends while it is built. */
type Bucket = "keeps" | "refuses" | "never answers"

/** What a test sets of the world round the object. */
interface World {
	bucket: Bucket
	secondDown: boolean
	alarm: number | null
}

const makeWorkspace = Effect.fnUntraced(function* () {
	yield* TestClock.setTime(START)
	const kept: Array<number> = []
	const tries: Array<number> = []
	const world: World = { bucket: "keeps", secondDown: false, alarm: null }
	const store = recordStore()
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	const alarm: Alarm = {
		get: Effect.sync(() => world.alarm),
		set: (at) => Effect.sync(() => void (world.alarm = at)),
		clear: Effect.sync(() => void (world.alarm = null)),
	}
	/** The object, woken: it remembers only what was stored. */
	const wake = Effect.gen(function* () {
		const record = yield* readBackupRecord(store)
		const keep = makeBackupKeeping(
			board,
			{
				write: writing((key, text) =>
					Effect.suspend(() => {
						const at = Number(/\d+/u.exec(key)?.[0])
						tries.push(at)
						if (world.bucket === "keeps") {
							kept.push(at)
							return Effect.succeed(text.length)
						}
						return world.bucket === "refuses" ? Effect.fail("no") : Effect.never
					}),
				),
				list: () => Effect.sync(() => kept.map((at) => `dump/backup-${at}.ndjson`)),
				delete: () => Effect.void,
				second: {
					...NO_SECOND,
					copy: () => (world.secondDown ? Effect.fail("second unavailable") : Effect.succeed(true)),
				},
			},
			record,
		)
		const { scheduler } = yield* makeWorkspaceClocks({
			erase: () => Effect.succeed(true),
			storage: {
				get: () => Promise.resolve(undefined),
				put: () => Promise.resolve(),
				delete: () => Promise.resolve(false),
			},
			alarm,
			runner: yield* makeAutomationRunner(),
			settle: Effect.void,
			later: (work) => work,
			backups: backupClock(board, record, keep, Effect.void),
			pushes: NO_PUSHES,
			files: NO_PUSHES,
			gitHub: [],
			pictures: NO_PUSHES,
			machines: NO_PUSHES,
			machineActs: NO_PUSHES,
			resumes: NO_PUSHES,
			thumbs: NO_THUMBS,
		})
		yield* scheduler.wake
		return { keep, scheduler, record }
	}).pipe(
		Effect.provide([Layer.succeed(Board, board), Layer.succeed(Pulse, { tell: Effect.void })]),
	)
	/** Time goes on by `ms`, the alarm ringing each time it is due. */
	const pass = Effect.fnUntraced(function* (
		scheduler: { readonly ring: Effect.Effect<void> },
		ms: number,
	) {
		const until = (yield* Effect.clockWith((clock) => clock.currentTimeMillis)) + ms
		while (world.alarm !== null && world.alarm <= until) {
			yield* TestClock.setTime(world.alarm)
			world.alarm = null
			yield* scheduler.ring
		}
		yield* TestClock.setTime(until)
	})
	const told = (who: string) =>
		board.notices.inbox(who).entries.map(({ title, excerpt, path }) => ({ title, excerpt, path }))
	return { board, kept, tries, world, wake, pass, told }
})

describe("the backup kept every day", () => {
	it.effect("keeps one a day, and a restart neither skips nor repeats one", () =>
		Effect.gen(function* () {
			const { board, kept, world, wake, pass } = yield* makeWorkspace()
			yield* pass((yield* wake).scheduler, HOUR)
			assert.deepStrictEqual(kept, [START])
			for (let hour = 0; hour < 48; hour += 1) {
				// woken afresh every hour, as after a sleep or a deploy
				world.alarm = null
				yield* pass((yield* wake).scheduler, HOUR)
			}
			assert.deepStrictEqual(kept, [START, START + DAY, START + 2 * DAY])
			const { record } = yield* wake
			assert.strictEqual(record.now().last?.at, START + 2 * DAY)
			assert.isAbove(record.now().last?.bytes ?? 0, 0)
			assert.deepStrictEqual(board.notices.inbox(ADA).entries, [])
		}),
	)

	it.effect("remembers the last confirmed second copy through an outage and a restart", () =>
		Effect.gen(function* () {
			const { wake, pass, world, kept } = yield* makeWorkspace()
			const { scheduler } = yield* wake
			yield* pass(scheduler, HOUR)
			world.secondDown = true
			yield* pass(scheduler, DAY)
			const restarted = yield* wake
			const last = restarted.record.now().last
			assert.strictEqual(last?.at, START + DAY)
			assert.strictEqual(last?.secondAt, START)
			assert.strictEqual(readGoing(restarted.record.now())?.last?.secondAt, START)
			world.secondDown = false
			yield* pass(restarted.scheduler, DAY)
			assert.strictEqual(restarted.record.now().last?.secondAt, START + 2 * DAY)
			assert.deepStrictEqual(kept, [START, START + DAY, START + 2 * DAY])
		}),
	)

	it("reads a record from before second copies were tracked without assuming one succeeded", () => {
		const old = { last: { at: START, bytes: 12 }, trying: null }
		assert.deepStrictEqual(readGoing(old), old)
	})

	it.effect("counts one somebody asked for: the next is a day after it", () =>
		Effect.gen(function* () {
			const { kept, wake, pass } = yield* makeWorkspace()
			const { keep, scheduler } = yield* wake
			yield* pass(scheduler, 5 * HOUR)
			assert.strictEqual(yield* keep, "Kept")
			yield* pass(scheduler, DAY)
			assert.deepStrictEqual(kept, [START, START + 5 * HOUR, START + 5 * HOUR + DAY])
		}),
	)

	it.effect("waits for somebody to join before it keeps one", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const record = yield* readBackupRecord(recordStore())
			const clock = backupClock(board, record, Effect.succeed("Kept"), Effect.void)
			assert.isNull(yield* clock.nextDue(START))
			board.people.join(ADA, "Ada", person(ADA, 1))
			assert.strictEqual(yield* clock.nextDue(START), 0)
		}),
	)

	it.effect("tries a failed one less and less, tells the owner once, and takes it back", () =>
		Effect.gen(function* () {
			const { board, tries, world, wake, pass, told } = yield* makeWorkspace()
			world.bucket = "refuses"
			const { scheduler } = yield* wake
			yield* pass(scheduler, 20 * HOUR)
			assert.deepStrictEqual(
				tries.slice(0, 5).map((at) => (at - START) / MINUTE),
				[0, 1, 3, 7, 15],
			)
			// from then on once an hour at most
			assert.isBelow(tries.length, 28)
			assert.deepStrictEqual(told(ADA), [])
			yield* pass(scheduler, 5 * HOUR)
			const [notice, ...more] = told(ADA)
			assert.deepStrictEqual(more, [])
			assert.strictEqual(notice?.title, "Backup")
			assert.strictEqual(notice?.path, "/settings/backup")
			assert.include(notice?.excerpt ?? "", "couldn't. It keeps trying.")
			// two more days of it, and a restart: still the one, and nobody else is told
			world.alarm = null
			const woken = yield* wake
			yield* pass(woken.scheduler, 2 * DAY)
			assert.deepStrictEqual(told(ADA), [notice])
			assert.deepStrictEqual(told(BEN), [])
			world.bucket = "keeps"
			yield* pass(woken.scheduler, HOUR)
			assert.deepStrictEqual(told(ADA), [])
			// a day without one again is news again
			world.bucket = "refuses"
			yield* pass(woken.scheduler, 3 * DAY)
			assert.strictEqual(told(ADA).length, 1)
			// every owner is told, one made since as well
			board.people.setRole(BEN, "owner", person(ADA, 2))
			yield* pass(woken.scheduler, 2 * HOUR)
			assert.deepStrictEqual([told(ADA).length, told(BEN).length], [1, 1])
		}),
	)

	it.effect("one that ended the object is tried a day later, not at every wake", () =>
		Effect.gen(function* () {
			const { tries, world, wake, pass, told } = yield* makeWorkspace()
			world.bucket = "never answers"
			const { keep } = yield* wake
			// it began, and the object ended before it did
			yield* Effect.forkChild(keep)
			yield* Effect.yieldNow
			assert.deepStrictEqual(tries, [START])
			world.bucket = "keeps"
			for (let minute = 0; minute < 23 * 60; minute += 30) {
				world.alarm = null
				yield* pass((yield* wake).scheduler, 30 * MINUTE)
			}
			assert.deepStrictEqual(tries, [START])
			yield* pass((yield* wake).scheduler, 2 * HOUR)
			assert.deepStrictEqual(tries, [START, START + DAY])
			assert.deepStrictEqual(told(ADA), [])
		}),
	)
})
