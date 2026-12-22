import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { assert, it } from "vitest"
import { readWaitingWhen } from "../src/Waiting.ts"
import type { WaitingStore } from "../src/Waiting.ts"

const id = "a".repeat(64)
const polling = (look: () => void) => {
	const kv: WaitingStore = {
		get: async () => {
			look()
			return null
		},
		put: async () => undefined,
		delete: async () => undefined,
	}
	return readWaitingWhen(kv, id, () => true)
}

it("looks again at 250, 750 and 1500 milliseconds on the request clock", async () =>
	Effect.runPromise(
		Effect.gen(function* () {
			let reads = 0
			const fiber = yield* Effect.forkChild(
				polling(() => {
					reads += 1
				}),
			)
			for (const [delay, count] of [
				[250, 1],
				[500, 2],
				[750, 3],
			] as const) {
				yield* TestClock.adjust(delay - 1)
				assert.strictEqual(reads, count)
				yield* TestClock.adjust(1)
				assert.strictEqual(reads, count + 1)
			}
			assert.isNull(yield* Fiber.join(fiber))
		}).pipe(Effect.provide(TestClock.layer())),
	))

for (const at of [1, 251, 751]) {
	it(`stops polling when interrupted at ${at} milliseconds`, async () =>
		Effect.runPromise(
			Effect.gen(function* () {
				let reads = 0
				const fiber = yield* Effect.forkChild(
					polling(() => {
						reads += 1
					}),
				)
				yield* TestClock.adjust(at)
				yield* Fiber.interrupt(fiber)
				const stopped = reads
				yield* TestClock.adjust(2000)
				assert.strictEqual(reads, stopped)
			}).pipe(Effect.provide(TestClock.layer())),
		))
}
