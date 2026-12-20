import type * as Alchemy from "alchemy"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import * as Clock from "effect/Clock"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"
import type { Alarm } from "./Scheduler.ts"

// The workspace's clocks ride on one scheduled callback, `workspace-clocks`, whose one job is the
// ring: the job's time is the alarm the scheduler sets, so the library alone sets the object's alarm.

/** The one job of the clocks' callback. */
const RING = "ring"

/**
 * The scheduler's alarm, as that job. Every time is given with a `progress` past the pending job's:
 * the library takes a schedule made inside a running job with no progress for that job's retry, and
 * backs off from the third ring on (two seconds, doubling) and parks it for an hour after a dozen. A
 * schedule whose progress is not past the pending job's is dropped, so each is made one at a time,
 * reading the job's progress first.
 */
export const makeClocksAlarm = (
	ring: Alchemy.Callback<unknown>,
	runtime: Context.Context<RuntimeContext>,
) =>
	Effect.map(Semaphore.make(1), (one): Alarm => ({
		get: ring.getStatus(RING).pipe(
			Effect.map((status) => status?.scheduledAt ?? null),
			Effect.orDie,
			Effect.provideContext(runtime),
		),
		set: (at) =>
			one
				.withPermits(1)(
					Effect.gen(function* () {
						const pending = yield* ring.getStatus(RING)
						const now = yield* Clock.currentTimeMillis
						yield* ring.schedule(RING, {
							at,
							payload: {},
							progress: Math.max(now, (pending?.progress ?? -1) + 1),
						})
					}),
				)
				.pipe(Effect.orDie, Effect.provideContext(runtime)),
		clear: ring.cancel(RING).pipe(Effect.orDie, Effect.provideContext(runtime)),
	}))
