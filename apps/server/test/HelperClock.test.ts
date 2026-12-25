import { assert, describe, it } from "@effect/vitest"
import { HELPERS_WAIT } from "@kira/board/BotHelpers"
import { makeBoard } from "@kira/board/Board"
import type { SentWith } from "@kira/board/SentWith"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"
import { helperClock } from "../src/HelperClock.ts"
import { NEVER_MOVED } from "../src/HostMoved.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// The helpers a bot started are followed until the last has stopped; then the bot is told once.

const ADA = "ada@example.com"
const [MAX, OWL] = [`agent_${"a".repeat(32)}`, `agent_${"b".repeat(32)}`]
const T0 = Date.UTC(2026, 11, 15, 8, 0)
const MINUTE = 60_000

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[OWL, "Owl"],
	] as const) {
		board.hosted.make({ id, name, emoji: "M", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: "vlt", keyDigest: `d_${name}` }, 3)
	}
	board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach("chat_00000001", "sesn_max", 5)
	board.helpers.start(
		"h1",
		MAX,
		ADA,
		[{ what: "Read the docs." }, { what: "Read the code.", bot: "Owl" }, { what: "Ask." }],
		T0,
	)
	const chats = (board.helpers.open()[0]?.helpers ?? []).map((each) => each.chat)
	const turns = new Map<string, HostTurn>()
	const told: Array<{ readonly run: string; readonly text: string; readonly once?: string }> = []
	const notes: Array<SentWith["kira"]> = []
	const stopped: Array<string> = []
	const down = { telling: false }
	const clock = helperClock(
		board,
		{
			latest: (run) =>
				Effect.succeed(turns.get(run) ?? { turn: "working", said: null, asks: false }),
			interrupt: (run) => Effect.sync(() => void stopped.push(run)),
			message: (run, text, _pictures, once, _mode, sent) =>
				down.telling
					? Effect.fail(new CheckfuError({ status: 503, message: "Unavailable" }))
					: Effect.sync(() => {
							told.push({ run, text, ...(once === undefined ? {} : { once }) })
							notes.push(sent?.kira)
							return "asked" as const
						}),
		},
		NEVER_MOVED,
	)
	/** a helper's run is over, as the clock of chats at work leaves it */
	const over = (index: number, turn: Partial<HostTurn>) => {
		turns.set(`sesn_${index}`, { turn: "ready", said: null, asks: false, ...turn })
		board.hosted.stood(chats[index] ?? "", "idle", T0 + MINUTE)
	}
	const begin = (index: number) => board.hosted.attach(chats[index] ?? "", `sesn_${index}`, T0 + 1)
	return { board, clock, chats, told, notes, stopped, down, over, begin }
}

describe("following the helpers a bot started", () => {
	it.effect("tells the bot once, when the last has stopped, what each said and which failed", () =>
		Effect.gen(function* () {
			const { board, clock, chats, told, notes, over, begin } = setUp()
			begin(0)
			begin(1)
			board.hosted.failChat(chats[2] ?? "", "The model is gone.", T0 + 2)
			over(0, { said: "The docs say yes." })
			yield* clock.tend(T0 + 2 * MINUTE)
			// one is still at work: nothing is said
			assert.deepStrictEqual(told, [])
			over(1, { said: "The code says no." })
			yield* clock.tend(T0 + 3 * MINUTE)
			yield* clock.tend(T0 + 4 * MINUTE)
			assert.deepStrictEqual(
				told.map((each) => each.run),
				["sesn_max"],
			)
			for (const words of ["The docs say yes.", "The code says no.", "The model is gone."]) {
				assert.include(told[0]?.text ?? "", words)
			}
			assert.deepStrictEqual(notes, [{ kind: "handed-back", line: "2 of 3 helpers finished" }])
			assert.isNull(yield* clock.nextDue(T0 + 5 * MINUTE))
		}),
	)

	it.effect("stops them all at their person's word, and says so to the bot", () =>
		Effect.gen(function* () {
			const { board, clock, told, stopped, begin } = setUp()
			begin(0)
			begin(1)
			yield* clock.tend(T0 + MINUTE)
			board.helpers.stop(board.helpers.open()[0]?.id ?? "", person(ADA, T0 + 2 * MINUTE))
			// at once, not at the next look
			assert.strictEqual(yield* clock.nextDue(T0 + 2 * MINUTE), T0 + 2 * MINUTE)
			yield* clock.tend(T0 + 2 * MINUTE)
			assert.sameMembers(stopped, ["sesn_0", "sesn_1"])
			assert.strictEqual(board.hosted.unstarted(9).length, 0)
			assert.strictEqual(told.length, 1)
			assert.include(told[0]?.text ?? "", "was stopped before it was done")
		}),
	)

	it.effect("stops one still at work after thirty minutes, and tells the bot what there is", () =>
		Effect.gen(function* () {
			const { clock, told, stopped, over, begin } = setUp()
			for (const index of [0, 1, 2]) {
				begin(index)
			}
			over(0, { said: "Done." })
			over(1, { said: "Done too." })
			yield* clock.tend(T0 + HELPERS_WAIT - 1)
			assert.strictEqual(told.length, 0)
			yield* clock.tend(T0 + HELPERS_WAIT)
			assert.deepStrictEqual(stopped, ["sesn_2"])
			assert.strictEqual(told.length, 1)
		}),
	)

	it.effect("says a helper that was stopped was, and tells nothing to a bot that is paused", () =>
		Effect.gen(function* () {
			for (const paused of [false, true]) {
				const { board, clock, told, over, begin } = setUp()
				for (const index of [0, 1, 2]) {
					begin(index)
					over(index, { said: "Half", ...(index === 1 ? { interrupted: true } : {}) })
				}
				board.bots.set(MAX, "paused", paused, person(ADA, T0 + MINUTE))
				yield* clock.tend(T0 + 2 * MINUTE)
				assert.strictEqual(told.length, paused ? 0 : 1)
				if (!paused) {
					assert.include(told[0]?.text ?? "", "was stopped before it was done")
				}
				assert.isNull(yield* clock.nextDue(T0 + 3 * MINUTE))
			}
		}),
	)

	it.effect("tells it again under the same name when the host could not be told", () =>
		Effect.gen(function* () {
			const { clock, told, down, over, begin } = setUp()
			for (const index of [0, 1, 2]) {
				begin(index)
				over(index, { said: `Part ${index}` })
			}
			down.telling = true
			yield* clock.tend(T0 + 2 * MINUTE)
			assert.isNotNull(yield* clock.nextDue(T0 + 3 * MINUTE))
			down.telling = false
			yield* clock.tend(T0 + 3 * MINUTE)
			assert.strictEqual(told.length, 1)
			assert.match(told[0]?.once ?? "", /^kira-helpers-helpers_/u)
		}),
	)
})
