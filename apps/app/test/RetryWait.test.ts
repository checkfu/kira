import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { waitToRetry } from "../src/RetryWait.ts"

afterEach(() => void vi.unstubAllGlobals())

describe("the wait before a broken line is tried again", () => {
	/** Whether a wait of a minute is over a second in, after `meanwhile`. */
	const overAfter = (meanwhile: (page: EventTarget) => void) =>
		Effect.gen(function* () {
			const page = new EventTarget()
			vi.stubGlobal("addEventListener", page.addEventListener.bind(page))
			vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page))
			const waiting = yield* Effect.forkChild(waitToRetry(60_000))
			yield* TestClock.adjust("1 second")
			meanwhile(page)
			yield* TestClock.adjust("1 second")
			const isOver = waiting.pollUnsafe() !== undefined
			yield* Fiber.interrupt(waiting)
			return isOver
		}).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)

	it("is over at once when the browser is online again, and else lasts", async () => {
		assert.isTrue(await overAfter((page) => void page.dispatchEvent(new Event("online"))))
		assert.isFalse(await overAfter(() => undefined))
	})
})
