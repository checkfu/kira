import { makeBoard } from "@kira/board/Board"
import { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { WORDS_A_RING, WORDS_AGAIN_AFTER, wordsClockOf } from "../src/WordsClock.ts"

const ADA = "ada@example.com"
const NOW = 1_800_000_000_000

const said = (seq: number, type: string, text: string) =>
	CodeEvent.make({
		seq,
		id: `e${seq}`,
		type,
		at: new Date(NOW + seq).toISOString(),
		text,
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	})

/** Sessions at rest, and an agent service that answers each run as `answer` says. */
const setUp = (count: number, answer: (run: string) => ReadonlyArray<CodeEvent> | CheckfuError) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (let at = 0; at < count; at += 1) {
		const id = `s${at}`
		board.code.host({ id, title: id, prompt: "Go", model: "m" }, person(ADA, NOW + at), id)
		board.code.attach(id, `run_${at}`, person(ADA, NOW + at), `attach${at}`)
		board.code.stood(id, "idle", NOW + at)
		// a person has only so many live at once: this one is over, its words are still to be read
		board.code.finished(id, NOW + at, "finished")
	}
	const read: Array<string> = []
	const clock = wordsClockOf(board, {
		wordsSaid: (run) => {
			read.push(run)
			const answered = answer(run)
			return answered instanceof CheckfuError ? Effect.fail(answered) : Effect.succeed(answered)
		},
	})
	const found = (words: string) => board.said.find(words, 50, ADA).map(({ session }) => session)
	return { board, clock, read, found }
}

describe("the clock that keeps what was said", () => {
	it.effect("reads conversations from before, the newest first, and then has nothing to do", () =>
		Effect.gen(function* () {
			const { clock, read, found } = setUp(WORDS_A_RING + 1, () => [
				said(1, "user.message", "Go"),
				said(2, "agent.message", "The tangerine helper."),
			])
			assert.strictEqual(yield* clock.nextDue(NOW), NOW)
			yield* clock.tend(NOW)
			assert.deepStrictEqual(read, ["run_5", "run_4", "run_3", "run_2", "run_1"])
			yield* clock.tend(NOW)
			assert.strictEqual(found("tangerine").length, WORDS_A_RING + 1)
			assert.isNull(yield* clock.nextDue(NOW))
		}),
	)

	it.effect("waits longer for one the service will not read, and reads the others meanwhile", () =>
		Effect.gen(function* () {
			let down = true
			const { clock, read, found } = setUp(2, (run) =>
				run === "run_1" && down
					? new CheckfuError({ status: 500, message: "no" })
					: [said(1, "user.message", "The tangerine helper.")],
			)
			yield* clock.tend(NOW)
			assert.deepStrictEqual(found("tangerine"), ["s0"])
			assert.strictEqual(yield* clock.nextDue(NOW), NOW + WORDS_AGAIN_AFTER)
			yield* clock.tend(NOW + 1)
			assert.strictEqual(read.length, 2)
			yield* clock.tend(NOW + WORDS_AGAIN_AFTER)
			assert.strictEqual(yield* clock.nextDue(NOW + WORDS_AGAIN_AFTER), NOW + 3 * WORDS_AGAIN_AFTER)
			down = false
			yield* clock.tend(NOW + 3 * WORDS_AGAIN_AFTER)
			assert.sameMembers(found("tangerine"), ["s0", "s1"])
		}),
	)

	it.effect("does not ask again for one the service no longer has", () =>
		Effect.gen(function* () {
			const { clock } = setUp(1, () => new CheckfuError({ status: 404, message: "gone" }))
			yield* clock.tend(NOW)
			assert.isNull(yield* clock.nextDue(NOW))
		}),
	)
})
