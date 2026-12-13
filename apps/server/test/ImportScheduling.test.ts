import { assert, describe, it } from "@effect/vitest"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Logger from "effect/Logger"
import { TestClock } from "effect/testing"
import { orRedelivered, orSaid } from "../src/ImportScheduling.ts"

// An import moves only because each step schedules the next: what becomes of a schedule that
// cannot be made.

class StorageSaidNo extends Data.TaggedError("StorageSaidNo") {}

/** A schedule that fails its first `failures` tries, counting them. */
const flaky = (failures: number) => {
	let tries = 0
	const schedule = Effect.suspend(() => {
		tries += 1
		return tries <= failures ? Effect.fail(new StorageSaidNo()) : Effect.void
	})
	return { schedule, tries: () => tries }
}

/** Runs `work` to its end on the test clock, answering how it ended and what it logged. */
const ended = <A, E>(work: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const logged: Array<string> = []
		const fiber = yield* Effect.forkChild(
			Effect.exit(work).pipe(
				Effect.provide(
					Logger.layer([Logger.make(({ message }) => void logged.push(JSON.stringify(message)))]),
				),
			),
		)
		yield* TestClock.adjust("10 seconds")
		return { exit: yield* Fiber.join(fiber), logged }
	})

describe("scheduling an import's next step", () => {
	it.effect("is tried again when it fails once, and nothing more is said", () =>
		Effect.gen(function* () {
			const once = flaky(1)
			const { exit, logged } = yield* ended(once.schedule.pipe(orRedelivered("next step")))
			assert.deepStrictEqual([exit._tag, once.tries(), logged], ["Success", 2, []])
		}),
	)

	it.effect(
		"inside a step, dies when it cannot be made at all, saying why: the step is delivered again",
		() =>
			Effect.gen(function* () {
				const never = flaky(Infinity)
				const { exit, logged } = yield* ended(
					never.schedule.pipe(
						orRedelivered("imports: the next step of imp_1 could not be scheduled"),
					),
				)
				// tried four times, then a defect: not a quiet success that leaves the import stuck
				assert.strictEqual(never.tries(), 4)
				assert.strictEqual(exit._tag, "Failure")
				assert.isTrue(
					logged.some((line) => line.includes("imp_1")),
					logged.join("\n"),
				)
			}),
	)

	it.effect("from a screen's call, is said and the call goes on", () =>
		Effect.gen(function* () {
			const never = flaky(Infinity)
			const { exit, logged } = yield* ended(
				never.schedule.pipe(orSaid("imports: imp_1 could not be nudged")),
			)
			assert.deepStrictEqual([exit._tag, never.tries()], ["Success", 4])
			assert.isTrue(
				logged.some((line) => line.includes("imp_1")),
				logged.join("\n"),
			)
		}),
	)
})
