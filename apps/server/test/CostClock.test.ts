import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { COSTS_AGAIN_AFTER, COSTS_GIVEN_UP_AFTER, makeCostClock } from "../src/CostClock.ts"
import { Board, Host } from "../src/Services.ts"
import { keepCosts, SETTLED_AFTER } from "../src/SessionCosts.ts"

// What a turn cost is read as it ends, and once more when its last request has its price: a chat of one
// turn has no other turn to make a missed one good.

const ADA = "ada@example.com"

/** What the service says of the one turn, or the status it refuses with. */
interface Said {
	micros: number | null
	refuses: number | null
	meanwhile: () => void
}

const setUp = Effect.gen(function* () {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.code.host({ id: "code_1", title: "Fix", prompt: "Fix", model: "m" }, person(ADA, 2), "s1")
	board.code.attach("code_1", "run_1", person(ADA, 3), "a1")
	const host: Said = {
		micros: null,
		refuses: null,
		meanwhile: () => undefined,
	}
	const turnCosts = () =>
		Effect.suspend(() => {
			host.meanwhile()
			return host.refuses === null
				? Effect.succeed([
						{ turn: 1, micros: host.micros, unpriced: host.micros === null ? 1 : 0, at: 4 },
					])
				: Effect.fail(new CheckfuError({ status: host.refuses, message: "no" }))
		})
	const [clock] = yield* makeCostClock(Effect.void).pipe(
		Effect.provide([Layer.succeed(Board, board), Layer.mock(Host)({ turnCosts })]),
	)
	if (clock === undefined) {
		return yield* Effect.die("no clock")
	}
	return { board, host, clock, ended: keepCosts({ turnCosts }, board, "code_1", "run_1") }
})

describe("what a turn cost", () => {
	it.effect(
		"is read again a moment after it ended, when a request stopped partway has its price",
		() =>
			Effect.gen(function* () {
				const { board, host, clock, ended } = yield* setUp
				yield* TestClock.setTime(1000)
				yield* ended
				assert.deepStrictEqual(board.costs.of("code_1"), { _tag: "NotKnown" })
				const due = 1000 + SETTLED_AFTER
				assert.strictEqual(yield* clock.nextDue(1000), due)
				host.micros = 700
				yield* clock.tend(due)
				assert.deepStrictEqual(board.costs.of("code_1"), { _tag: "Known", micros: 700 })
				assert.isNull(yield* clock.nextDue(due))
			}),
	)

	it.effect("is read again too when it ended while an earlier one was being read", () =>
		Effect.gen(function* () {
			const { board, host, clock, ended } = yield* setUp
			yield* ended
			const next = SETTLED_AFTER + 1 + SETTLED_AFTER
			host.meanwhile = () => board.costs.readAt("code_1", next)
			yield* clock.tend(SETTLED_AFTER)
			assert.strictEqual(yield* clock.nextDue(SETTLED_AFTER), next)
		}),
	)

	it.effect("is asked for less and less while the service does not answer, and then no more", () =>
		Effect.gen(function* () {
			const { board, host, clock, ended } = yield* setUp
			host.refuses = 503
			yield* ended
			let at = SETTLED_AFTER
			const gaps: Array<number> = []
			for (let tried = 1; tried < COSTS_GIVEN_UP_AFTER; tried++) {
				yield* clock.tend(at)
				const next = (yield* clock.nextDue(at)) ?? at
				gaps.push((next - at) / COSTS_AGAIN_AFTER)
				at = next
			}
			assert.deepStrictEqual(gaps, [1, 2, 4, 8, 16, 32, 60, 60, 60])
			yield* clock.tend(at)
			assert.isNull(yield* clock.nextDue(at))
			// back again, the next turn that ends reads it all
			host.refuses = null
			host.micros = 5
			yield* ended
			assert.deepStrictEqual(board.costs.of("code_1"), { _tag: "Known", micros: 5 })
		}),
	)

	it.effect("is asked for no more once the service has the run no longer", () =>
		Effect.gen(function* () {
			const { host, clock, ended } = yield* setUp
			host.refuses = 404
			yield* ended
			yield* clock.tend(SETTLED_AFTER)
			assert.isNull(yield* clock.nextDue(SETTLED_AFTER))
		}),
	)
})
