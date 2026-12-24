import { Clock as EffectClock, Data, Effect } from "effect"
import { recovering } from "./Recover.ts"

// A workspace has one alarm. Every piece of work that runs on time is a clock here, and the
// scheduler alone sets the alarm: to the earliest moment any clock is due. So no two of them
// ever move the alarm out from under each other. The alarm is one of the library's scheduled
// callbacks (Workspace.ts), so the library's other callbacks (an import's steps) and the clocks
// share the object's alarm through the library alone.

/**
 * A clock's word that it is still due and could do none of what was due, as when the agent service
 * cannot be reached: it rings again after RETRY_AFTER, not after DUE_AFTER. Said only when nothing
 * got done, so one session the service will not answer for does not hold up the rest.
 */
export class NothingDone extends Data.TaggedError("NothingDone")<{ readonly why: string }> {}

/** A piece of work that runs on time. */
export interface Clock {
	readonly name: string
	/** When it next wants to run; null while it has nothing to do. */
	readonly nextDue: (now: number) => Effect.Effect<number | null>
	/** Its work, run once it is due. It moves its own next due time on, or clears it, or says it could not. */
	readonly tend: (now: number) => Effect.Effect<void, NothingDone>
}

/** The one alarm, as the object's storage holds it. */
export interface Alarm {
	readonly get: Effect.Effect<number | null>
	readonly set: (at: number) => Effect.Effect<void>
	readonly clear: Effect.Effect<void>
}

/** RETRY_AFTER: how soon the alarm rings again for a clock whose attempt failed. */
export const RETRY_AFTER = 60_000

/**
 * DUE_AFTER: the soonest the alarm rings again, after a ring, for a clock due later. SEEN in
 * review: a clock always due a few ms ahead rang the alarm in a tight loop, billed and never
 * hibernating.
 */
export const DUE_AFTER = 1000

export interface Scheduler {
	/** A clock may be due sooner than the alarm is set for: the alarm moves earlier, never later. */
	readonly wake: Effect.Effect<void>
	/** The alarm rang: each clock that is due tends, on its own, then the alarm is set again. */
	readonly ring: Effect.Effect<void>
	/**
	 * A wake for when no alarm is set: an object whose alarm was set some other way, before its
	 * clocks rode on this one, rings it once. With one set it does nothing, so a clock that
	 * failed keeps its RETRY_AFTER.
	 */
	readonly seed: Effect.Effect<void>
}

/** The earlier of two moments, either of which may be none. */
const sooner = (one: number | null, two: number | null) =>
	one === null ? two : two === null ? one : Math.min(one, two)

/**
 * When something is next due. One whose read fails is logged and asked again after RETRY_AFTER:
 * it must not stop the others, or leave the alarm unset, which would stop them all for good. An
 * answer that is no time (NaN, or without end) is a failed read too: NaN comes through every
 * Math.max and Math.min here, so one clock's would be the alarm's.
 */
const readDue = (name: string, read: Effect.Effect<number | null>, now: number) =>
	read.pipe(
		Effect.filterOrFail(
			(due) => due === null || Number.isFinite(due),
			(due) => new Error(`it answered ${due}, which is no time`),
		),
		recovering(`scheduler: ${name} could not say when it is due`, now + RETRY_AFTER),
	)

export const makeScheduler = (alarm: Alarm, clocks: ReadonlyArray<Clock>): Scheduler => {
	const retryAt = new WeakMap<Clock, number>()
	const dueOf = (clock: Clock, now: number) =>
		Effect.map(readDue(`the ${clock.name} clock`, clock.nextDue(now), now), (due) => {
			if (due === null) {
				retryAt.delete(clock)
				return null
			}
			return Math.max(due, retryAt.get(clock) ?? due)
		})
	const earliest = (now: number) =>
		Effect.map(
			Effect.forEach(clocks, (clock) => dueOf(clock, now)),
			(dues) => dues.reduce(sooner, null),
		)
	const wake = Effect.gen(function* () {
		const now = yield* EffectClock.currentTimeMillis
		const due = yield* earliest(now)
		if (due === null) {
			return
		}
		// a clock due "at once" says 0 (a queue never asked): it is due now, brought up to now
		// before it meets the alarm set, or 0 would always be the sooner and be set again and
		// again, for a time the platform refuses (setAlarm() takes a time after 0)
		const at = Math.max(due, now)
		const set = yield* alarm.get
		if (set === null || at < set) {
			// a refusal must not fail the request that woke the clocks: it is logged, and the next wake tries again
			yield* alarm
				.set(at)
				.pipe(
					recovering(
						"scheduler: the alarm could not be set, tried again on the next wake",
						undefined,
					),
				)
		}
	})
	return {
		wake,
		seed: Effect.flatMap(alarm.get, (set) => (set === null ? wake : Effect.void)),
		ring: Effect.gen(function* () {
			const now = yield* EffectClock.currentTimeMillis
			const failed: Array<Clock> = []
			for (const clock of clocks) {
				const due = yield* dueOf(clock, now)
				if (due !== null && due <= now) {
					// one clock failing leaves the others to run, and is tried again when next due
					// its own span in the ring's trace, and its name on everything it logs
					const succeeded = yield* clock
						.tend(now)
						.pipe(
							Effect.withSpan(`clock.${clock.name}`),
							Effect.as(true),
							recovering(`scheduler: the ${clock.name} clock failed`, false),
							Effect.annotateLogs({ clock: clock.name }),
						)
					if (succeeded) {
						retryAt.delete(clock)
					} else {
						failed.push(clock)
					}
				}
			}
			// A slow call can take longer than the retry interval. Count from the end of the ring.
			const ended = yield* EffectClock.currentTimeMillis
			for (const clock of failed) {
				retryAt.set(clock, ended + RETRY_AFTER)
			}
			const next = yield* earliest(ended)
			// not recovered from: with no alarm set and nobody asking, every clock would stop. The ring
			// fails instead, and the runtime rings again by itself
			yield* (next === null ? alarm.clear : alarm.set(Math.max(next, ended + DUE_AFTER))).pipe(
				Effect.tapCause((cause) =>
					Effect.logError(
						"scheduler: the alarm could not be set after a ring, which rings again",
						cause,
					),
				),
			)
		}),
	}
}
