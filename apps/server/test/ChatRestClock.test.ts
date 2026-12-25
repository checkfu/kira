import { makeBoard } from "@kira/board/Board"
import { monthOf } from "@kira/board/BotBudgets"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { makeChatRestClock, REST_AGAIN_AFTER } from "../src/ChatRestClock.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { Board, Host } from "../src/Services.ts"

// A chat app linked to a bot is heard by the agent service: while the bot is paused, or at its monthly
// limit, the service is told to hear nobody by it, and its person again once it goes on.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const FIVE = 5_000_000
const T = Date.UTC(2026, 11, 15, 8, 0)

/** Ada's bot Max, shared, with a chat app of hers and one of Ben's linked to it. */
const setUp = Effect.gen(function* () {
	const sql = memory()
	const board = makeBoard(sql)
	const ada = (at: number) => person(ADA, at)
	board.people.join(ADA, "Ada", ada(1))
	board.people.join(BEN, "Ben", person(BEN, 2), true)
	board.hosted.make({ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" }, ada(3), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	board.hosted.edit(MAX, { shared: true }, ada(5))
	const link = { type: "chatapp", path: "/p", application: "A0", team: "T0", bot: MAX }
	board.chatChannels.made({ ...link, id: "inc_ada", person: ADA, sender: "U0ADA" }, 6)
	board.chatChannels.made({ ...link, id: "inc_ben", person: BEN, sender: "U0BEN" }, 7)
	const heard: Array<readonly [channel: string, sender: string | null]> = []
	const host: { refuses: number | null } = { refuses: null }
	const [clock] = yield* makeChatRestClock(Effect.void).pipe(
		Effect.provide([
			Layer.succeed(Board, board),
			Layer.mock(Host)({
				hearing: (channel, sender) =>
					Effect.suspend(() => {
						if (host.refuses !== null) {
							return Effect.fail(new CheckfuError({ status: host.refuses, message: "no" }))
						}
						heard.push([channel, sender])
						return Effect.void
					}),
			}),
		]),
	)
	if (clock === undefined) {
		return yield* Effect.die("no clock")
	}
	const pause = (to: boolean, at: number) => board.bots.set(MAX, "paused", to, ada(at))
	/** what the service says Max has spent of a limit of five dollars */
	const spent = (micros: number, at: number) =>
		board.botBudgets.kept(
			{ bot: MAX, agent: "agent_host_1" },
			{ budget: "bdg_1", limit: FIVE, spent: micros },
			at,
		)
	/** how Ben's link stands, as its card says it */
	const standing = (now: number) => board.chatChannels.standingOf({ id: "inc_ben", bot: MAX }, now)
	return { sql, board, clock, heard, host, pause, spent, standing, ada }
})

describe("a chat app linked to a bot that rests", () => {
	it.effect("hears nobody while the bot is paused, and its person again once it is resumed", () =>
		Effect.gen(function* () {
			const { board, clock, heard, pause, standing } = yield* setUp
			assert.strictEqual(yield* clock.nextDue(T), null)
			pause(true, T)
			assert.deepStrictEqual(standing(T), { rests: "paused", untold: true })
			assert.strictEqual(yield* clock.nextDue(T), 0)
			yield* clock.tend(T)
			assert.sameDeepMembers(heard, [
				["inc_ada", null],
				["inc_ben", null],
			])
			assert.deepStrictEqual(
				[yield* clock.nextDue(T), standing(T)],
				[null, { rests: "paused", untold: false }],
			)
			pause(false, T + 1)
			assert.deepStrictEqual(standing(T + 1), { rests: null, untold: true })
			yield* clock.tend(T + 1)
			assert.sameDeepMembers(heard.slice(2), [
				["inc_ada", "U0ADA"],
				["inc_ben", "U0BEN"],
			])
			assert.deepStrictEqual(
				[yield* clock.nextDue(T + 1), standing(T + 1)],
				[null, { rests: null, untold: false }],
			)
			assert.isDefined(board.chatChannels.of(MAX, BEN), "it is the same link")
		}),
	)

	it.effect(
		"is not heard again once its person does no work here, though it is yet to be revoked",
		() =>
			Effect.gen(function* () {
				const { board, clock, heard, pause, ada } = yield* setUp
				pause(true, T)
				yield* clock.tend(T)
				board.setRole(BEN, "viewer", ada(T + 1))
				pause(false, T + 2)
				yield* clock.tend(T + 2)
				assert.deepStrictEqual(heard.slice(2), [["inc_ada", "U0ADA"]])
			}),
	)

	it.effect("rests at the monthly limit until the next month, and tells a teammate once why", () =>
		Effect.gen(function* () {
			const { sql, board, clock, heard, spent, ada } = yield* setUp
			board.hosted.edit(MAX, { limit: FIVE }, ada(T))
			spent(FIVE - 1, T)
			assert.strictEqual(yield* clock.nextDue(T), null)
			spent(FIVE, T + 1)
			yield* clock.tend(T + 1)
			assert.strictEqual(heard.length, 2)
			const of = (who: string) =>
				toldTo(sql, who).filter((words) => words.includes("in your chat app"))
			assert.strictEqual(of(BEN).length, 1)
			// Ada was told that it stopped, and what to do, as its person
			assert.strictEqual(of(ADA).length, 0)
			const next = monthOf(T).to
			assert.strictEqual(yield* clock.nextDue(next), 0)
			yield* clock.tend(next)
			assert.strictEqual(
				of(BEN).length,
				0,
				"it reads what Ben writes again: that it didn't is withdrawn",
			)
			assert.sameDeepMembers(heard.slice(2), [
				["inc_ada", "U0ADA"],
				["inc_ben", "U0BEN"],
			])
		}),
	)

	it.effect(
		"is tried again when the service could not be told, and let go when it has it no more",
		() =>
			Effect.gen(function* () {
				const { board, clock, heard, host, pause, standing } = yield* setUp
				pause(true, T)
				host.refuses = 503
				yield* clock.tend(T)
				assert.deepStrictEqual([heard, yield* clock.nextDue(T)], [[], T + REST_AGAIN_AFTER])
				assert.deepStrictEqual(standing(T), { rests: "paused", untold: true })
				host.refuses = null
				yield* clock.tend(T + REST_AGAIN_AFTER)
				assert.strictEqual(heard.length, 2)
				host.refuses = 404
				pause(false, T + 100_000)
				yield* clock.tend(T + 100_000)
				assert.isUndefined(board.chatChannels.of(MAX, BEN))
				assert.strictEqual(yield* clock.nextDue(T + 100_000), null)
			}),
	)
})
