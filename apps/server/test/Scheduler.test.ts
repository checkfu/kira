import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { makeScheduler, RETRY_AFTER } from "../src/Scheduler.ts"
import type { Alarm, Clock } from "../src/Scheduler.ts"

// The one alarm, shared: each clock says when it is next due, and the scheduler sets the alarm
// to the earliest, runs whichever are due when it rings, and sets it again.

const NOW = 1_000_000

/** An alarm held in memory, as the object's storage would hold it. */
const memoryAlarm = () => {
	let at: number | null = null
	const alarm: Alarm = {
		get: Effect.sync(() => at),
		set: (to) => Effect.sync(() => void (at = to)),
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
})
