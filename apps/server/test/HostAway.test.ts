import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { failedAgain, InRing, isAway, makeSparing, SPARED_FOR } from "../src/HostAway.ts"

// The agent service away for a while: a ring of the clocks must not wait out every call it would make.

interface Failed {
	readonly status: number
	readonly unanswered?: true
}
const SILENT: Failed = { status: 504, unanswered: true }

/** A service that answers as it is told to, asked through the gate. */
const service = () => {
	let answers: "well" | "never" | "no" = "never"
	let asked = 0
	const sparing = makeSparing<Failed>({ status: 502, unanswered: true })
	const call = sparing(
		Effect.suspend(() => {
			asked += 1
			return answers === "well"
				? Effect.succeed("yes")
				: Effect.fail(answers === "never" ? SILENT : { status: 400 })
		}),
	)
	return {
		asked: () => asked,
		goes: (to: typeof answers) => void (answers = to),
		byPerson: Effect.result(call),
		byClock: Effect.result(call).pipe(Effect.provideService(InRing, true)),
	}
}

describe("the agent service away", () => {
	it.effect("is asked by the clocks a few times, then once a minute until it answers", () =>
		Effect.gen(function* () {
			const { asked, goes, byClock } = service()
			yield* Effect.replicateEffect(byClock, 20)
			assert.strictEqual(asked(), 3)
			yield* TestClock.adjust(SPARED_FOR)
			yield* Effect.replicateEffect(byClock, 20)
			assert.strictEqual(asked(), 4)
			goes("well")
			yield* TestClock.adjust(SPARED_FOR)
			// back: the one that went to see lets the rest go
			yield* Effect.replicateEffect(byClock, 20)
			assert.strictEqual(asked(), 24)
		}),
	)

	it.effect("is always asked for a person, whose answer lets the clocks ask again", () =>
		Effect.gen(function* () {
			const { asked, goes, byClock, byPerson } = service()
			yield* Effect.replicateEffect(byPerson, 5)
			assert.strictEqual(asked(), 5)
			yield* byClock
			assert.strictEqual(asked(), 5)
			goes("well")
			yield* byPerson
			assert.strictEqual((yield* byClock)._tag, "Success")
			assert.strictEqual(asked(), 7)
		}),
	)

	it.effect("is not what a service that says no is", () =>
		Effect.gen(function* () {
			const { asked, goes, byClock } = service()
			goes("no")
			yield* Effect.replicateEffect(byClock, 10)
			assert.strictEqual(asked(), 10)
		}),
	)

	it("counts no failure against what did not reach it, and one against what it refused or never answered", () => {
		assert.deepStrictEqual(
			[0, 1, 4].map((before) => [
				failedAgain(before, { status: 502, unanswered: true }),
				failedAgain(before, SILENT),
				failedAgain(before, { status: 500 }),
			]),
			[
				[1, 1, 1],
				[1, 2, 2],
				[4, 5, 5],
			],
		)
		assert.deepStrictEqual(
			[SILENT, { status: 503 }, { status: 500 }, { status: 429 }, { status: 404 }].map(isAway),
			[true, true, false, false, false],
		)
	})
})
