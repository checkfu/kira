import { Clock as EffectClock, Effect } from "effect"
import { recovering } from "./Recover.ts"

// A workspace has one alarm. Every piece of work that runs on time (the errors clock today; an
// automation's schedule and the check on runs in flight next) is a clock here, and the
// scheduler alone sets the alarm: to the earliest moment any clock is due. So no two of them
// ever move the alarm out from under each other.

/** A piece of work that runs on time. */
export interface Clock {
	readonly name: string
	/** When it next wants to run; null while it has nothing to do. */
	readonly nextDue: (now: number) => Effect.Effect<number | null>
	/** Its work, run once it is due. It moves its own next due time on, or clears it. */
	readonly tend: (now: number) => Effect.Effect<void>
}

/** The one alarm, as the object's storage holds it. */
export interface Alarm {
	readonly get: Effect.Effect<number | null>
	readonly set: (at: number) => Effect.Effect<void>
	readonly clear: Effect.Effect<void>
}

/** RETRY_AFTER: how soon the alarm rings again for a clock still due after it ran: one that failed. */
export const RETRY_AFTER = 60_000

export interface Scheduler {
	/** A clock may be due sooner than the alarm is set for: the alarm moves earlier, never later. */
	readonly wake: Effect.Effect<void>
	/** The alarm rang: each clock that is due tends, on its own, then the alarm is set again. */
	readonly ring: Effect.Effect<void>
}

export const makeScheduler = (alarm: Alarm, clocks: ReadonlyArray<Clock>): Scheduler => {
	/**
	 * When a clock is next due. One whose read fails is logged and asked again after RETRY_AFTER:
	 * it must not stop the others, or leave the alarm unset, which would stop them all for good.
	 */
	const dueOf = (clock: Clock, now: number) =>
		clock
			.nextDue(now)
			.pipe(
				recovering(
					`scheduler: the ${clock.name} clock could not say when it is due`,
					now + RETRY_AFTER,
				),
			)
	const earliest = (now: number) =>
		Effect.map(
			Effect.forEach(clocks, (clock) => dueOf(clock, now)),
			(dues) =>
				dues.reduce<number | null>(
					(soonest, due) =>
						due === null ? soonest : soonest === null ? due : Math.min(soonest, due),
					null,
				),
		)
	return {
		wake: Effect.gen(function* () {
			const now = yield* EffectClock.currentTimeMillis
			const due = yield* earliest(now)
			if (due === null) {
				return
			}
			const set = yield* alarm.get
			if (set === null || due < set) {
				yield* alarm.set(due)
			}
		}),
		ring: Effect.gen(function* () {
			const now = yield* EffectClock.currentTimeMillis
			for (const clock of clocks) {
				const due = yield* dueOf(clock, now)
				if (due !== null && due <= now) {
					// one clock failing leaves the others to run, and is tried again when next due
					yield* clock
						.tend(now)
						.pipe(recovering(`scheduler: the ${clock.name} clock failed`, undefined))
				}
			}
			const next = yield* earliest(now)
			yield* next === null ? alarm.clear : alarm.set(Math.max(next, now + RETRY_AFTER))
		}),
	}
}
