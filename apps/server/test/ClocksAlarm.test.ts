import { assert, describe, it } from "@effect/vitest"
import type * as Alchemy from "alchemy"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { workspaceRuntime } from "../src/WorkspaceRuntime.ts"
import { makeClocksAlarm } from "../src/ClocksAlarm.ts"

// The clocks' alarm is the time of one job of the library's scheduled callbacks. The library counts a
// schedule made with no progress, inside a job that runs, as that job's retry: it waits two seconds,
// doubling, and after a dozen deliveries parks the job for an hour, so a ring that set its own next
// time would be put off further with each ring. It drops a schedule whose progress is not past the
// pending job's. Both are kept here as the library keeps them (AlarmCallback.ts), over a job held in
// memory.

const NOW = 1_800_000_000_000

/** A job as the library holds it: its time, and its progress, which only goes forward. */
const heldJob = () => {
	let job: { at: number; progress: number | undefined } | undefined
	/** how many times a schedule was taken as a retry or dropped */
	const lost: Array<number> = []
	const callback: Alchemy.Callback<unknown> = {
		schedule: (_id, options) =>
			Effect.sync(() => {
				if (options.at === undefined) {
					return
				}
				const at = typeof options.at === "number" ? options.at : options.at.getTime()
				const past = job?.progress ?? -1
				if (options.progress === undefined || options.progress <= past) {
					lost.push(at)
					return
				}
				job = { at, progress: options.progress }
			}),
		cancel: () => Effect.sync(() => void (job = undefined)),
		getStatus: () =>
			Effect.sync(() =>
				job === undefined ? undefined : { scheduledAt: job.at, progress: job.progress },
			),
	}
	return { callback, job: () => job, lost }
}

const runtime = Context.make(RuntimeContext, {
	Type: "test",
	id: "test",
	env: {},
	get: () => Effect.undefined,
	set: (id) => Effect.succeed(id),
})

describe("the clocks' alarm", () => {
	it.effect("keeps each event's services and span for callbacks and deferred work", () =>
		Effect.gen(function* () {
			const marker = Context.Reference("request-marker", { defaultValue: () => "missing" })
			const captured = yield* workspaceRuntime.pipe(
				Effect.provideContext(runtime),
				Effect.provideService(marker, "initialization"),
				Effect.withSpan("initialization"),
			)
			const seen: Array<ReadonlyArray<string>> = []
			const observe = Effect.gen(function* () {
				const span = yield* Effect.orDie(Effect.currentSpan)
				seen.push([(yield* RuntimeContext).id, yield* marker, span.name])
			})
			const alarm = yield* makeClocksAlarm(
				{ ...heldJob().callback, cancel: () => observe },
				captured,
			)
			const deferred: Array<Promise<void>> = []
			const waitUntil = Effect.contextWith((context: Context.Context<RuntimeContext>) =>
				Effect.sync(() => {
					deferred.push(Effect.runPromiseWith(context)(observe))
				}),
			)
			for (const event of ["first", "second"]) {
				yield* Effect.andThen(alarm.clear, waitUntil.pipe(Effect.provideContext(captured))).pipe(
					Effect.provideService(marker, event),
					Effect.withSpan(event),
				)
				for (const pending of deferred.splice(0)) {
					yield* Effect.promise(() => pending)
				}
			}
			assert.deepStrictEqual(
				seen,
				["first", "first", "second", "second"].map((event) => ["test", event, event]),
			)
		}),
	)

	it.effect("is the time of the ring job, none while none is held", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const held = heldJob()
			const alarm = yield* makeClocksAlarm(held.callback, runtime)
			assert.isNull(yield* alarm.get)
			yield* alarm.set(NOW + 60_000)
			assert.strictEqual(yield* alarm.get, NOW + 60_000)
			yield* alarm.clear
			assert.isNull(yield* alarm.get)
		}),
	)

	it.effect("sets each time with progress past the pending job's, however the time moves", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const held = heldJob()
			const alarm = yield* makeClocksAlarm(held.callback, runtime)
			// later, then earlier, then the same moment again, all in one millisecond
			for (const at of [NOW + 60_000, NOW + 5000, NOW + 5000, NOW + 1000]) {
				yield* alarm.set(at)
				assert.strictEqual(held.job()?.at, at)
			}
			assert.deepStrictEqual(held.lost, [])
			// and again after it was cleared, with the time moved on
			yield* alarm.clear
			yield* TestClock.adjust("1 second")
			yield* alarm.set(NOW + 70_000)
			assert.strictEqual(held.job()?.at, NOW + 70_000)
			assert.deepStrictEqual(held.lost, [])
		}),
	)

	it.effect("takes sets made at once one after the other, none dropped", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const held = heldJob()
			const alarm = yield* makeClocksAlarm(held.callback, runtime)
			yield* Effect.all([alarm.set(NOW + 9000), alarm.set(NOW + 3000), alarm.set(NOW + 6000)], {
				concurrency: "unbounded",
			})
			assert.deepStrictEqual(held.lost, [])
			assert.strictEqual(held.job()?.at, NOW + 6000)
		}),
	)
})
