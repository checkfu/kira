import { Clock as EffectClock, Effect } from "effect"
import { recovering } from "./Recover.ts"

// A workspace has one alarm. Every piece of work that runs on time (the errors clock today; an
// automation's schedule and the check on runs in flight next) is a clock here, and the
// scheduler alone sets the alarm: to the earliest moment any clock is due. So no two of them
// ever move the alarm out from under each other.
//
// The alarm has one other user: the library's scheduled callbacks (an import's steps), which
// keep their own wakes in their own tables and set the alarm to the earliest of those, knowing
// nothing of the clocks. So the scheduler is told their earliest wake (`other`) and never sets
// the alarm past it or clears it while one is held; and after they have set it, a `wake` puts
// it back to the earliest of both. On a ring the library runs its callbacks first and this
// scheduler last, so what `ring` sets is what stands.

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

/** OTHER_AFTER: the soonest the alarm rings again, after a ring, for the other user's wake. */
export const OTHER_AFTER = 1000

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

export const makeScheduler = (
	alarm: Alarm,
	clocks: ReadonlyArray<Clock>,
	/** The earliest wake the alarm's other user holds; null while it holds none. */
	other: Effect.Effect<number | null> = Effect.succeed(null),
): Scheduler => {
	/** When a clock is next due. */
	const dueOf = (clock: Clock, now: number) =>
		readDue(`the ${clock.name} clock`, clock.nextDue(now), now)
	const otherDue = (now: number) => readDue("the alarm's other user", other, now)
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
	/**
	 * When the alarm should come back for the clocks, after a ring that began and ended at these
	 * moments: each clock when it is next due. One already due when the ring began, and due still,
	 * failed (or left its row where it was): RETRY_AFTER from the end, since the work itself can
	 * take longer than that. One due later comes no sooner than DUE_AFTER from the end, also when
	 * its moment passed while the others worked: it has not failed, it has not had its turn.
	 */
	const nextAfterRing = (began: number, ended: number) =>
		Effect.map(
			Effect.forEach(clocks, (clock) => dueOf(clock, ended)),
			(dues) =>
				dues.reduce<number | null>(
					(soonest, due) =>
						sooner(
							soonest,
							due === null
								? null
								: due <= began
									? ended + RETRY_AFTER
									: Math.max(due, ended + DUE_AFTER),
						),
					null,
				),
		)
	return {
		wake: Effect.gen(function* () {
			const now = yield* EffectClock.currentTimeMillis
			const due = sooner(yield* earliest(now), yield* otherDue(now))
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
		}),
		ring: Effect.gen(function* () {
			const now = yield* EffectClock.currentTimeMillis
			for (const clock of clocks) {
				const due = yield* dueOf(clock, now)
				if (due !== null && due <= now) {
					// one clock failing leaves the others to run, and is tried again when next due
					// its own span in the ring's trace, and its name on everything it logs
					yield* clock
						.tend(now)
						.pipe(
							Effect.withSpan(`clock.${clock.name}`),
							recovering(`scheduler: the ${clock.name} clock failed`, undefined),
							Effect.annotateLogs({ clock: clock.name }),
						)
				}
			}
			// a clock still due is one that failed: it waits RETRY_AFTER, and it alone; a clock due
			// later comes back when it is due, but DUE_AFTER later at the soonest. The other user's wake is not this
			// scheduler's to put off for long, but one still overdue after its own pass on this
			// ring (a row it left where it was) must not ring again at once, for ever:
			// OTHER_AFTER later at the soonest. A step a second late costs nothing; a loop costs.
			// All of it counts from when the work ended: a slow host can hold a clock for minutes, and a
			// moment counted from the start would be past already.
			const ended = yield* EffectClock.currentTimeMillis
			const mine = yield* nextAfterRing(now, ended)
			const theirs = yield* otherDue(ended)
			const next = sooner(mine, theirs === null ? null : Math.max(theirs, ended + OTHER_AFTER))
			// not recovered from: with no alarm set and nobody asking, every clock would stop. The ring
			// fails instead, and the runtime rings again by itself
			yield* (next === null ? alarm.clear : alarm.set(next)).pipe(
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
