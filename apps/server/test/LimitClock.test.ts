import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { startRun } from "../src/CodeRuns.ts"
import { LOOK_AT_WORK_EVERY } from "../src/CodeStandings.ts"
import { TOLD_AFTER } from "../src/Backoff.ts"
import { LIMIT_AGAIN_AFTER, makeLimitClock } from "../src/LimitClock.ts"
import { Board, Host } from "../src/Services.ts"
import { scriptedHost, standingsClocks } from "./host.ts"

// A session that stops at its spending limit, and its person raising or removing it: the service is
// told, and what waited for the agent goes then, not before.

const ADA = "ada@example.com"
const START = 1_800_000_000_000
const FIVE = 5_000_000
const ID = "code_1"

/** Ada's session with a $5 limit, started on a scripted host, and the two clocks that follow it. */
const setUp = Effect.gen(function* () {
	const sql = memory()
	const board = makeBoard(sql)
	const ada = (at: number) => person(ADA, at)
	board.people.join(ADA, "Ada", ada(1))
	const host = scriptedHost()
	const session = board.code.host(
		{ id: ID, title: "Go", prompt: "Build it", model: "m", spendLimit: FIVE, effort: "high" },
		ada(START),
		"k1",
	)
	yield* startRun(board, host, session, ada(START))
	const [standings] = standingsClocks(board, host)
	const [limits] = yield* makeLimitClock(Effect.void).pipe(
		Effect.provide([Layer.succeed(Board, board), Layer.mock(Host)(host)]),
	)
	if (standings === undefined || limits === undefined) {
		return yield* Effect.die("no clocks")
	}
	const run = `run_${ID}`
	/** Its turn ends for this reason at a time, and the clock that looks at it rings. */
	const ends = (stopped: string, at: number) => {
		host.moves(run, { turn: "ready", said: null, asks: false, stopped, at })
		return standings.tend(at + LOOK_AT_WORK_EVERY)
	}
	const raise = (was: number | null, to: number | null, at: number) =>
		board.code.edit(ID, "spend_limit", was, to, ada(at), `raise:${at}`)
	return { board, sql, host, run, ends, raise, limits, ada }
})

describe("a hosted session's spending limit", () => {
	it.effect("goes with its start, with its effort, and is not told again", () =>
		Effect.gen(function* () {
			const { host, limits } = yield* setUp
			assert.deepInclude(host.asked()[0], { spendLimit: FIVE, effort: "high" })
			assert.strictEqual(yield* limits.nextDue(START), null)
			yield* limits.tend(START + 1)
			assert.deepStrictEqual(host.limits, [])
		}),
	)

	it.effect("reached, holds what waits until it is raised, and then sends it", () =>
		Effect.gen(function* () {
			const { board, host, run, ends, raise, limits, ada } = yield* setUp
			board.codeWaiting.add({ id: "w1", session: ID, text: "and the tests" }, ada(START + 5))
			yield* ends("budget_reached", START + 1000)
			assert.deepStrictEqual(
				[board.code.get(ID)?.life._tag, board.code.get(ID)?.limitStop, host.heard],
				["Idle", "reached", []],
			)
			raise(FIVE, 2 * FIVE, START + 100_000)
			assert.strictEqual(yield* limits.nextDue(START + 100_000), 0)
			yield* limits.tend(START + 100_001)
			assert.deepStrictEqual(host.limits, [{ run, limit: 2 * FIVE }])
			assert.deepStrictEqual(host.heard, [{ run, text: "and the tests" }])
			assert.strictEqual(board.code.get(ID)?.limitStop, null)
			assert.strictEqual(yield* limits.nextDue(START + 100_002), null)
		}),
	)

	it.effect("that can't be checked is put right by removing it, not by raising it", () =>
		Effect.gen(function* () {
			const { board, ends, raise, limits, ada, host, run } = yield* setUp
			board.codeWaiting.add({ id: "w1", session: ID, text: "go on" }, ada(START + 5))
			yield* ends("budget_unavailable", START + 1000)
			raise(FIVE, 2 * FIVE, START + 100_000)
			yield* limits.tend(START + 100_001)
			assert.deepStrictEqual([board.code.get(ID)?.limitStop, host.heard], ["unpriced", []])
			raise(2 * FIVE, null, START + 200_000)
			yield* limits.tend(START + 200_001)
			assert.deepStrictEqual(
				[board.code.get(ID)?.limitStop, host.heard, host.limits.at(-1)],
				[null, [{ run, text: "go on" }], { run, limit: null }],
			)
		}),
	)

	it.effect(
		"that the service keeps refusing is told less and less, and its person is told in words at the fifth",
		() =>
			Effect.gen(function* () {
				const { board, sql, host, ends, raise, limits } = yield* setUp
				yield* ends("budget_reached", START + 1000)
				raise(FIVE, 2 * FIVE, START + 100_000)
				host.goes("down")
				let at = START + 100_001
				const gaps: Array<number> = []
				for (let tried = 1; tried <= 7; tried += 1) {
					const pulse = board.pulse()
					yield* limits.tend(at)
					// the notice writes no change line: the pages are told by the pulse moving
					if (tried === TOLD_AFTER) {
						assert.isAbove(board.pulse(), pulse)
					}
					const due = (yield* limits.nextDue(at + 1)) ?? at
					gaps.push((due - at) / 60_000)
					assert.strictEqual(toldTo(sql, ADA).join(" ").includes("5 tries"), tried >= 5)
					at = due
				}
				assert.deepStrictEqual(gaps, [1, 2, 4, 8, 16, 32, 60])
				assert.strictEqual(board.code.get(ID)?.limitStop, "reached")
			}),
	)

	it.effect(
		"the service could not be told is told again a minute on, and nothing goes before",
		() =>
			Effect.gen(function* () {
				const { board, sql, host, ends, raise, limits } = yield* setUp
				yield* ends("budget_reached", START + 1000)
				raise(FIVE, 2 * FIVE, START + 100_000)
				host.goes("down")
				yield* limits.tend(START + 100_001)
				assert.strictEqual(board.code.get(ID)?.limitStop, "reached")
				assert.strictEqual(
					yield* limits.nextDue(START + 100_002),
					START + 100_001 + LIMIT_AGAIN_AFTER,
				)
				host.goes("up")
				yield* limits.tend(START + 100_001 + LIMIT_AGAIN_AFTER)
				assert.strictEqual(board.code.get(ID)?.limitStop, null)
			}),
	)
})
