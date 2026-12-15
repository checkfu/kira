import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Logger from "effect/Logger"
import * as References from "effect/References"
import { TestClock } from "effect/testing"
import { DUE_AFTER, makeScheduler, OTHER_AFTER, RETRY_AFTER } from "../src/Scheduler.ts"
import type { Alarm, Clock } from "../src/Scheduler.ts"

// The one alarm, shared: each clock says when it is next due, and the scheduler sets the alarm
// to the earliest, runs whichever are due when it rings, and sets it again.

const NOW = 1_000_000

/** An alarm held in memory, as the object's storage would hold it. */
const memoryAlarm = () => {
	let at: number | null = null
	const alarm: Alarm = {
		get: Effect.sync(() => at),
		// the platform refuses a time of 0 or less
		set: (to) =>
			to <= 0
				? Effect.die(new Error("setAlarm() cannot be called with an alarm time <= 0"))
				: Effect.sync(() => void (at = to)),
		clear: Effect.sync(() => void (at = null)),
	}
	return { alarm, at: () => at }
}

/** A clock that runs every `every` from when it last ran, until it is stopped. */
const everyClock = (name: string, first: number | null, every: number, ran: Array<string>) => {
	let due = first
	const clock: Clock = {
		name,
		nextDue: () => Effect.succeed(due),
		tend: (now) =>
			Effect.sync(() => {
				ran.push(`${name}@${now}`)
				due = now + every
			}),
	}
	return { clock, stop: () => void (due = null), dueAt: (at: number) => void (due = at) }
}

describe("the scheduler", () => {
	it.effect("rings at once for a clock due at 0, never setting the alarm for a time of 0", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			let at: number | null = null
			// the platform refuses an alarm time of 0 or less
			const alarm: Alarm = {
				get: Effect.sync(() => at),
				set: (to) =>
					to <= 0
						? Effect.die(new Error("setAlarm() cannot be called with an alarm time <= 0"))
						: Effect.sync(() => void (at = to)),
				clear: Effect.sync(() => void (at = null)),
			}
			// a queue never asked is due "at once": 0
			const never = everyClock("queue", 0, 60_000, ran)
			const scheduler = makeScheduler(alarm, [never.clock])
			yield* scheduler.wake
			assert.strictEqual(at, NOW)
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`queue@${NOW}`])
		}),
	)

	// SEEN on a stage: one clock's bad time failed every request. NaN is the worst of them: neither
	// Math.max nor Math.min takes it out, and no comparison with it is true
	for (const bad of [Number.NaN, -Infinity, Infinity]) {
		it.effect(`takes a clock due at ${bad} as one that could not say, and runs the others`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const ran: Array<string> = []
				const set: Array<number> = []
				const store = memoryAlarm()
				const alarm: Alarm = {
					...store.alarm,
					set: (to) =>
						Effect.andThen(
							Effect.sync(() => void set.push(to)),
							store.alarm.set(to),
						),
				}
				const broken = everyClock("broken", bad, 60_000, ran)
				const good = everyClock("good", NOW, 600_000, ran)
				const scheduler = makeScheduler(alarm, [broken.clock, good.clock])
				yield* scheduler.wake
				assert.strictEqual(store.at(), NOW)
				yield* scheduler.ring
				assert.deepStrictEqual(ran, [`good@${NOW}`])
				// it is asked again soon, and does not ring in a loop meanwhile
				assert.strictEqual(store.at(), NOW + RETRY_AFTER)
				assert.deepStrictEqual(set, [NOW, NOW + RETRY_AFTER])
			}),
		)
	}

	it.effect("takes the other user's wake the same way when it is no time", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const store = memoryAlarm()
			const good = everyClock("good", NOW + 30_000, 600_000, [])
			const scheduler = makeScheduler(store.alarm, [good.clock], Effect.succeed(Number.NaN))
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW + 30_000)
			yield* scheduler.ring
			assert.strictEqual(store.at(), NOW + 30_000)
		}),
	)

	it.effect("brings a clock due at 0 up to now before it meets the alarm already set", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const store = memoryAlarm()
			const late = everyClock("late", NOW + 600_000, 600_000, [])
			const never = everyClock("queue", null, 60_000, [])
			const scheduler = makeScheduler(store.alarm, [late.clock, never.clock])
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW + 600_000)
			never.dueAt(0)
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW)
			// a later wake does not push it out again
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW)
		}),
	)

	it.effect("answers a wake whose alarm could not be set, and sets it on the next", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			let at: number | null = null
			let refuse = true
			const alarm: Alarm = {
				get: Effect.sync(() => at),
				set: (to) =>
					refuse
						? Effect.die(new Error("the platform refused"))
						: Effect.sync(() => void (at = to)),
				clear: Effect.sync(() => void (at = null)),
			}
			const scheduler = makeScheduler(alarm, [everyClock("a", NOW + 60_000, 60_000, []).clock])
			yield* scheduler.wake
			assert.isNull(at)
			refuse = false
			yield* scheduler.wake
			assert.strictEqual(at, NOW + 60_000)
		}),
	)

	it.effect("sets the alarm to the earliest due clock, and only ever earlier on a wake", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			const store = memoryAlarm()
			const slow = everyClock("slow", NOW + 600_000, 600_000, ran)
			const fast = everyClock("fast", null, 60_000, ran)
			const scheduler = makeScheduler(store.alarm, [slow.clock, fast.clock])
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW + 600_000)
			// a clock due sooner moves it earlier
			fast.dueAt(NOW + 60_000)
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW + 60_000)
			// one due later never moves it on
			fast.dueAt(NOW + 900_000)
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW + 60_000)
			assert.deepStrictEqual(ran, [])
		}),
	)

	it.effect("runs only the clocks that are due when it rings, then sets the next", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			const store = memoryAlarm()
			const slow = everyClock("slow", NOW + 600_000, 600_000, ran)
			const fast = everyClock("fast", NOW + 60_000, 60_000, ran)
			const scheduler = makeScheduler(store.alarm, [slow.clock, fast.clock])
			yield* scheduler.wake
			yield* TestClock.setTime(NOW + 60_000)
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`fast@${NOW + 60_000}`])
			assert.strictEqual(store.at(), NOW + 120_000)
			yield* TestClock.setTime(NOW + 600_000)
			yield* scheduler.ring
			assert.deepStrictEqual(ran.slice(1), [`slow@${NOW + 600_000}`, `fast@${NOW + 600_000}`])
			// with nothing left to do, no alarm
			slow.stop()
			fast.stop()
			yield* scheduler.ring
			assert.isNull(store.at())
		}),
	)

	it.effect("gives each clock that runs a span of its own, and its name on what it logs", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const spans: Array<string> = []
			const logged: Array<unknown> = []
			const telling = (name: string, due: number): Clock => ({
				name,
				nextDue: () => Effect.succeed(due),
				tend: () =>
					Effect.gen(function* () {
						spans.push((yield* Effect.currentSpan).name)
						yield* Effect.logWarning("it did something")
					}).pipe(Effect.orDie),
			})
			const scheduler = makeScheduler(memoryAlarm().alarm, [
				telling("errors", NOW),
				telling("later", NOW + 60_000),
				telling("bots", NOW),
			])
			yield* scheduler.ring.pipe(
				Effect.provide(
					Logger.layer([
						Logger.make(({ fiber }) => {
							logged.push(fiber.getRef(References.CurrentLogAnnotations)["clock"])
						}),
					]),
				),
			)
			assert.deepStrictEqual(spans, ["clock.errors", "clock.bots"])
			assert.deepStrictEqual(logged, ["errors", "bots"])
		}),
	)

	it.effect("lets one failing clock not stop the rest, and tries it again a while later", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			const store = memoryAlarm()
			const broken: Clock = {
				name: "broken",
				nextDue: () => Effect.succeed(NOW),
				tend: () => Effect.die("no"),
			}
			const fine = everyClock("fine", NOW, 600_000, ran)
			const scheduler = makeScheduler(store.alarm, [broken, fine.clock])
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`fine@${NOW}`])
			// still due, so the alarm comes back, not at once
			assert.strictEqual(store.at(), NOW + RETRY_AFTER)
		}),
	)

	// The clocks that follow a run and ask a bot come round in well under RETRY_AFTER: a ring must
	// not put one that ran fine off to the wait meant for one that failed.
	it.effect(
		"brings a clock that runs every fifteen seconds back in fifteen, beside one that failed",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const ran: Array<string> = []
				const store = memoryAlarm()
				const broken: Clock = {
					name: "broken",
					nextDue: () => Effect.succeed(NOW),
					tend: () => Effect.die("no"),
				}
				const follow = everyClock("follow", NOW, 15_000, ran)
				const scheduler = makeScheduler(store.alarm, [broken, follow.clock])
				yield* scheduler.ring
				assert.deepStrictEqual(ran, [`follow@${NOW}`])
				// the one that ran is not dragged out to the broken one's retry
				assert.strictEqual(store.at(), NOW + 15_000)
				// and alone, it comes round every fifteen seconds, ring after ring
				const alone: Array<string> = []
				const single = memoryAlarm()
				const only = everyClock("follow", NOW, 15_000, alone)
				const one = makeScheduler(single.alarm, [only.clock])
				yield* one.ring
				assert.strictEqual(single.at(), NOW + 15_000)
				yield* TestClock.setTime(NOW + 15_000)
				yield* one.ring
				assert.strictEqual(single.at(), NOW + 30_000)
				assert.deepStrictEqual(alone, [`follow@${NOW}`, `follow@${NOW + 15_000}`])
			}),
	)

	it.effect("counts from when the work ended, however long a clock took", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const store = memoryAlarm()
			// a host that never answers: the clock waits two minutes for it, then fails and is due still
			const slow: Clock = {
				name: "slow",
				nextDue: () => Effect.succeed(NOW),
				tend: () => Effect.andThen(Effect.sleep("2 minutes"), Effect.die("no answer")),
			}
			const ring = yield* Effect.forkChild(makeScheduler(store.alarm, [slow]).ring)
			yield* TestClock.adjust("2 minutes")
			yield* Fiber.join(ring)
			assert.strictEqual(store.at(), NOW + 120_000 + RETRY_AFTER)
		}),
	)

	it.effect(
		"gives a clock that came due while another worked its turn at once, not as one that failed",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const ran: Array<string> = []
				const store = memoryAlarm()
				let slowDue: number | null = NOW
				const slow: Clock = {
					name: "slow",
					nextDue: () => Effect.succeed(slowDue),
					tend: () =>
						Effect.andThen(
							Effect.sleep("2 minutes"),
							Effect.sync(() => {
								slowDue = null
							}),
						),
				}
				const patient = everyClock("patient", NOW + 30_000, 600_000, ran)
				// the one that waits comes first, so this ring has passed it by when its moment comes
				const ring = yield* Effect.forkChild(makeScheduler(store.alarm, [patient.clock, slow]).ring)
				yield* TestClock.adjust("2 minutes")
				yield* Fiber.join(ring)
				assert.deepStrictEqual(ran, [])
				assert.strictEqual(store.at(), NOW + 120_000 + DUE_AFTER)
			}),
	)

	it.effect(
		"fails a ring whose alarm could not be set, so the runtime rings again, and says why",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const logged: Array<string> = []
				const good = everyClock("good", NOW, 60_000, [])
				const alarm: Alarm = {
					...memoryAlarm().alarm,
					set: () => Effect.die(new Error("no storage")),
				}
				const ended = yield* Effect.exit(makeScheduler(alarm, [good.clock]).ring).pipe(
					Effect.provide(
						Logger.layer([Logger.make(({ message }) => void logged.push(JSON.stringify(message)))]),
					),
				)
				assert.isTrue(Exit.isFailure(ended))
				assert.isTrue(logged.some((line) => line.includes("could not be set after a ring")))
			}),
	)

	it.effect("keeps every other clock running when one cannot say when it is due", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			const store = memoryAlarm()
			const before = everyClock("before", NOW, 600_000, ran)
			const after = everyClock("after", NOW, 600_000, ran)
			// its read throws, as a row that cannot be read would
			const broken: Clock = {
				name: "broken",
				nextDue: () =>
					Effect.sync(() => {
						throw new Error("the row could not be read")
					}),
				tend: () => Effect.sync(() => void ran.push("broken")),
			}
			const scheduler = makeScheduler(store.alarm, [before.clock, broken, after.clock])
			// a wake still sets the alarm, to no later than the retry
			yield* scheduler.wake
			assert.strictEqual(store.at(), NOW)
			// a ring runs the clocks on both sides of it, never the broken one, and sets the alarm
			// again: the broken clock is asked once more after the retry, the others when due
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`before@${NOW}`, `after@${NOW}`])
			assert.strictEqual(store.at(), NOW + RETRY_AFTER)
			// and it goes on so: the next ring is the same, the alarm never left unset
			yield* TestClock.setTime(NOW + RETRY_AFTER)
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`before@${NOW}`, `after@${NOW}`])
			assert.strictEqual(store.at(), NOW + 2 * RETRY_AFTER)
		}),
	)

	// The alarm's other user: the library's scheduled callbacks, which set and delete the same
	// alarm from their own rows and know nothing of the clocks.
	it.effect("a callback's wake survives a ring with no clock due", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const store = memoryAlarm()
			// an import's step, armed for now by the step that just ran in this same ring
			const scheduler = makeScheduler(store.alarm, [], Effect.succeed(NOW))
			yield* scheduler.ring
			assert.strictEqual(store.at(), NOW + OTHER_AFTER)
		}),
	)

	it.effect(
		"an overdue wake the ring did not clear rings again no sooner than a second later",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const store = memoryAlarm()
				// a row long overdue that its own pass left where it was: ring after ring
				const scheduler = makeScheduler(store.alarm, [], Effect.succeed(NOW - 600_000))
				yield* scheduler.ring
				assert.strictEqual(store.at(), NOW + OTHER_AFTER)
				assert.isAtLeast(OTHER_AFTER, 1000)
				yield* TestClock.setTime(NOW + OTHER_AFTER)
				yield* scheduler.ring
				assert.strictEqual(store.at(), NOW + 2 * OTHER_AFTER)
			}),
	)

	it.effect(
		"a ring sets the earliest of a clock's next and a callback's wake, whichever it is",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const ran: Array<string> = []
				const clock = everyClock("clock", NOW + 300_000, 300_000, ran)
				let held: number | null = NOW + 86_400_000
				const store = memoryAlarm()
				const scheduler = makeScheduler(
					store.alarm,
					[clock.clock],
					Effect.sync(() => held),
				)
				yield* scheduler.ring
				assert.strictEqual(store.at(), NOW + 300_000)
				held = NOW + 5000
				yield* scheduler.ring
				assert.strictEqual(store.at(), NOW + 5000)
				assert.deepStrictEqual(ran, [])
			}),
	)

	it.effect(
		"a clock's wake survives a callback scheduled later, and a callback's last row going",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const ran: Array<string> = []
				const clock = everyClock("clock", NOW + 60_000, 60_000, ran)
				let held: number | null = null
				const store = memoryAlarm()
				const scheduler = makeScheduler(
					store.alarm,
					[clock.clock],
					Effect.sync(() => held),
				)
				yield* scheduler.wake
				assert.strictEqual(store.at(), NOW + 60_000)
				// the callbacks schedule a wake a day out and set the alarm to it, as they do
				held = NOW + 86_400_000
				yield* store.alarm.set(held)
				yield* scheduler.wake
				assert.strictEqual(store.at(), NOW + 60_000)
				// their last row is done, and they delete the alarm, as they do
				held = null
				yield* store.alarm.clear
				yield* scheduler.wake
				assert.strictEqual(store.at(), NOW + 60_000)
			}),
	)

	it.effect("never rings again sooner than DUE_AFTER for a clock always due a moment ahead", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW)
			const ran: Array<string> = []
			const store = memoryAlarm()
			// tended, it is due again 5ms on: the alarm must not follow it there
			const eager = everyClock("eager", NOW, 5, ran)
			const scheduler = makeScheduler(store.alarm, [eager.clock])
			yield* scheduler.ring
			assert.deepStrictEqual(ran, [`eager@${NOW}`])
			assert.strictEqual(store.at(), NOW + DUE_AFTER)
			// one due later than that still comes back when it is due
			eager.dueAt(NOW + 30_000)
			yield* scheduler.ring
			assert.strictEqual(store.at(), NOW + 30_000)
		}),
	)
})
