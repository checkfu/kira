import { assert, it } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { makeDeliveries } from "../src/Deliveries.ts"
import type { Attempt } from "../src/Deliveries.ts"

const neverAgain = () => Effect.die("attempted another dispatch")
const accept = (attempt: Attempt) =>
	Effect.gen(function* () {
		assert.isTrue(yield* attempt.dispatch)
		yield* attempt.confirm
		return yield* attempt.answer
	})

it.effect("claims a name once per session and rejects stale attempts after a clean refusal", () =>
	Effect.gen(function* () {
		const deliver = yield* makeDeliveries
		const ready = yield* Deferred.make<Attempt>()
		const first = yield* Effect.forkScoped(
			deliver("a", "w", (attempt) =>
				Effect.andThen(Deferred.succeed(ready, attempt), Effect.never),
			),
		)
		const stale = yield* Deferred.await(ready)
		assert.strictEqual(yield* deliver("a", "w", neverAgain), "failed")
		assert.strictEqual(yield* deliver("b", "w", accept), "sent")
		yield* Fiber.interrupt(first)
		assert.strictEqual(
			yield* deliver("a", "w", (attempt) =>
				Effect.gen(function* () {
					assert.isFalse(yield* stale.dispatch)
					yield* stale.confirm
					return yield* accept(attempt)
				}),
			),
			"sent",
		)
	}),
)

it.effect(
	"retains uncertainty across interruption and permits late confirmation after a relay timeout",
	() =>
		Effect.gen(function* () {
			const deliver = yield* makeDeliveries
			for (const timeout of [false, true]) {
				const key = String(timeout)
				const ready = yield* Deferred.make<Attempt>()
				const first = yield* Effect.forkScoped(
					deliver("a", key, (attempt) =>
						Effect.gen(function* () {
							yield* attempt.dispatch
							yield* Deferred.succeed(ready, attempt)
							return yield* attempt.answer
						}),
					),
				)
				const owner = yield* Deferred.await(ready)
				if (timeout) {
					yield* TestClock.adjust("65 seconds")
					assert.strictEqual(yield* Fiber.join(first), "failed")
				} else {
					yield* Fiber.interrupt(first)
				}
				yield* TestClock.adjust("1 day")
				assert.strictEqual(yield* deliver("a", key, neverAgain), "failed")
				yield* owner.confirm
				assert.strictEqual(yield* deliver("a", key, neverAgain), "sent")
			}
		}),
)
