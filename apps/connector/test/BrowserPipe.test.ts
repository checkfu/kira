import { assert, describe, it } from "@effect/vitest"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { makeBrowserLine } from "../src/BrowserPipe.ts"

const Nothing = Schema.Struct({})

/** A line to a browser that says only what the test has it say. */
const silent = Effect.gen(function* () {
	const says = yield* Queue.unbounded<Uint8Array, Cause.Done>()
	const line = yield* makeBrowserLine(Stream.fromQueue(says), () => Effect.void)
	return {
		ask: (method: string) =>
			Effect.forkChild(Effect.exit(line.ask(undefined, method, {}, Nothing))),
		answers: (id: number) =>
			Queue.offer(says, new TextEncoder().encode(`${JSON.stringify({ id, result: {} })}\0`)),
	}
})

describe("how long a browser is waited for", () => {
	it.effect("has a minute to start, and twenty seconds for an answer after that", () =>
		Effect.gen(function* () {
			const { ask, answers } = yield* silent
			const first = yield* ask("Target.setAutoAttach")
			yield* TestClock.adjust("50 seconds")
			yield* answers(1)
			assert.strictEqual((yield* Fiber.join(first))._tag, "Success")
			const second = yield* ask("Page.navigate")
			yield* TestClock.adjust("20 seconds")
			assert.include(
				String(yield* Fiber.join(second)),
				"The browser did not answer Page.navigate in time.",
			)
		}).pipe(Effect.scoped),
	)

	it.effect("says a browser that never spoke did not start", () =>
		Effect.gen(function* () {
			const { ask } = yield* silent
			const first = yield* ask("Target.setAutoAttach")
			yield* TestClock.adjust("1 minute")
			assert.include(String(yield* Fiber.join(first)), "The browser did not start in time.")
		}).pipe(Effect.scoped),
	)
})
