import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { COUNTED_AFTER, makeNameTending, nameIn } from "../src/NameTending.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)
const TRACE = "TypeError: undefined is not a function\n  at checkout.ts:41"

/** A session whose first turn ended, and a host whose model answers a question with `said`. */
const setUp = (said: string | null | CheckfuError) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada)
	board.code.host(
		{ id: "s", title: "TypeError: undefined is not a function", prompt: TRACE, model: "m" },
		ada,
		"s",
	)
	board.code.attach("s", "run_1", ada, "attach")
	board.code.stood("s", "idle", 2)
	const asked: Array<{ readonly beside: string | null; readonly text: string }> = []
	const held: Array<Effect.Effect<void>> = []
	const tend = makeNameTending(
		board,
		{
			latest: () =>
				Effect.succeed({ turn: "ready", said: "The cart was empty. Fixed.", asks: false }),
			askOnce: (question) => {
				asked.push(question)
				return said instanceof CheckfuError
					? Effect.fail(said)
					: Effect.succeed({ session: "one", said })
			},
			costOfOne: () => Effect.succeed({ micros: 12, unpriced: 0 }),
		},
		(work) => Effect.sync(() => void held.push(work)),
		Effect.void,
	)
	const land = Effect.gen(function* () {
		for (const work of held.splice(0)) {
			const going = yield* Effect.forkChild(work)
			yield* TestClock.adjust(COUNTED_AFTER)
			yield* Fiber.join(going)
		}
	})
	return { board, asked, tend, land }
}

describe("naming sessions", () => {
	it.effect("names one from what was asked and answered, once, and keeps what that cost", () =>
		Effect.gen(function* () {
			const { board, asked, tend, land } = setUp("“Fix crash on an empty cart.”")
			yield* tend
			// a change while the model is asked asks no second time
			yield* tend
			yield* land
			yield* tend
			assert.strictEqual(asked.length, 1)
			assert.strictEqual(asked[0]?.beside, "m")
			assert.include(asked[0]?.text, TRACE)
			assert.include(asked[0]?.text, "The cart was empty.")
			assert.strictEqual(board.code.get("s")?.title, "Fix crash on an empty cart")
			assert.deepStrictEqual(board.costs.of("s"), { _tag: "Known", micros: 12 })
		}),
	)

	it.effect("leaves the prompt's first line where no name came, and does not ask again", () =>
		Effect.gen(function* () {
			for (const said of [null, "", new CheckfuError({ status: 402, message: "No key" })]) {
				const { board, asked, tend, land } = setUp(said)
				yield* tend
				yield* land
				yield* tend
				assert.strictEqual(asked.length, 1)
				assert.strictEqual(board.code.get("s")?.title, "TypeError: undefined is not a function")
			}
		}),
	)

	it("reads a name out of what a model says", () => {
		assert.strictEqual(nameIn('  "Fix the login redirect."\nBecause…'), "Fix the login redirect")
		assert.strictEqual(nameIn("**Bump `effect` to 4.2**"), "Bump `effect` to 4.2")
		assert.isNull(nameIn("“”"))
		assert.isNull(nameIn(`I would call this ${"very ".repeat(20)}long`))
	})
})
