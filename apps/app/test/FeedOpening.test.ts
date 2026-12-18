import { Effect, Fiber, Queue, Stream } from "effect"
import type { Cause } from "effect"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "vitest"
import { feedOpened } from "../src/FeedOpening.ts"

// KIR-833: a feed opens on all it already holds, told once it has been read, and goes on as it comes.

/** A stream whose elements arrive when the test says so, each holding all before it, as a feed's do. */
const feed = <E = never>() =>
	Effect.gen(function* () {
		const queue = yield* Queue.unbounded<number, E | Cause.Done>()
		return { queue, stream: Stream.fromQueue(queue) }
	})

const told = Effect.fnUntraced(function* <A, E>(stream: Stream.Stream<A, E>) {
	const out = yield* Queue.unbounded<A>()
	const fiber = yield* Effect.forkChild(
		Stream.runForEach(stream, (each) => Queue.offer(out, each)).pipe(Effect.ignore),
	)
	return { out, fiber }
})

const run = <A>(effect: Effect.Effect<A, never, never>) =>
	effect.pipe(Effect.provide(TestClock.layer()), Effect.scoped, Effect.runPromise)

describe("a feed that is opening", () => {
	it("is told as one, the last of what it said, once it has gone quiet", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const { out, fiber } = yield* told(feedOpened(stream))
				for (const value of [1, 2, 3]) {
					yield* Queue.offer(queue, value)
					yield* TestClock.adjust("100 millis")
				}
				// nothing is told while it goes on
				assert.strictEqual(yield* Queue.size(out), 0)
				yield* TestClock.adjust("250 millis")
				assert.deepStrictEqual(yield* Queue.takeAll(out), [3])
				yield* Fiber.interrupt(fiber)
			}),
		))

	it("counts what it is held for from its first telling, however long it was to say anything", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const { out, fiber } = yield* told(feedOpened(stream))
				yield* TestClock.adjust("10 seconds")
				yield* Queue.offer(queue, 1)
				yield* TestClock.adjust("100 millis")
				yield* Queue.offer(queue, 2)
				yield* TestClock.adjust("100 millis")
				assert.strictEqual(yield* Queue.size(out), 0)
				yield* TestClock.adjust("250 millis")
				assert.deepStrictEqual(yield* Queue.takeAll(out), [2])
				yield* Fiber.interrupt(fiber)
			}),
		))

	it("goes on as it comes once it is told, with nothing held back", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const { out, fiber } = yield* told(feedOpened(stream))
				yield* Queue.offer(queue, 1)
				yield* TestClock.adjust("300 millis")
				assert.deepStrictEqual(yield* Queue.takeAll(out), [1])
				yield* Queue.offer(queue, 2)
				yield* TestClock.adjust("1 millis")
				assert.deepStrictEqual(yield* Queue.takeAll(out), [2])
				yield* Queue.offer(queue, 3)
				yield* TestClock.adjust("1 millis")
				assert.deepStrictEqual(yield* Queue.takeAll(out), [3])
				yield* Fiber.interrupt(fiber)
			}),
		))

	it("is told after the most it is held for, though it never goes quiet", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const { out, fiber } = yield* told(feedOpened(stream))
				let value = 0
				for (let step = 0; step < 30; step += 1) {
					value += 1
					yield* Queue.offer(queue, value)
					yield* TestClock.adjust("100 millis")
				}
				const heard = yield* Queue.takeAll(out)
				// the opening was told once, within 2 seconds, then each as it came
				assert.isAbove(heard.length, 1)
				assert.isAtMost(heard[0] ?? 0, 22)
				assert.strictEqual(heard.at(-1), 30)
				yield* Fiber.interrupt(fiber)
			}),
		))

	it("is told what it had when it ends, and then ends", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const finished = yield* Queue.unbounded<string>()
				const { out, fiber } = yield* told(
					feedOpened(stream).pipe(Stream.ensuring(Queue.offer(finished, "over"))),
				)
				yield* Queue.offer(queue, 1)
				yield* Queue.offer(queue, 2)
				yield* Queue.end(queue)
				yield* TestClock.adjust("1 millis")
				yield* Fiber.join(fiber)
				assert.deepStrictEqual(yield* Queue.takeAll(out), [2])
				assert.deepStrictEqual(yield* Queue.takeAll(finished), ["over"])
			}),
		))

	it("is told nothing, and then ends, when it ends having said nothing", () =>
		run(
			Effect.gen(function* () {
				const { queue, stream } = yield* feed()
				const { out, fiber } = yield* told(feedOpened(stream))
				yield* Queue.end(queue)
				yield* TestClock.adjust("1 millis")
				yield* Fiber.join(fiber)
				assert.strictEqual(yield* Queue.size(out), 0)
			}),
		))
})
