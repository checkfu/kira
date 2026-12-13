import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { ASK_EVERY, GIVE_UP_AFTER, makeBotClocks } from "../src/BotClocks.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
/** 2026-12-14, a Monday, 08:00 UTC. */
const MONDAY_8 = Date.UTC(2026, 11, 14, 8, 0)
const NINE = MONDAY_8 + 3_600_000

/** What Ada's bots told her in her inbox, in their words. */
const toldOf = (board: ReturnType<typeof makeBoard>) =>
	board.notices
		.inbox(ADA)
		.entries.filter((entry) => entry.subjectType === "bot")
		.map((entry) => entry.excerpt)

type Turn = { readonly turn: "working" | "ready" | "ended"; readonly said: string | null }

/** Ada's bot Max, made, with a task at nine on weekdays; a host that answers as told. */
const setUp = (
	answer: () => Effect.Effect<Turn, CheckfuError> = () =>
		Effect.succeed({ turn: "ready", said: "Nothing is due today." }),
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.tasks.add(
		{ id: TASK, bot: MAX, prompt: "What's due today?", cron: "0 9 * * 1-5", timezone: "UTC" },
		person(ADA, MONDAY_8),
	)
	let starts = 0
	const asked: Array<string> = []
	const [tasks, heard] = makeBotClocks(
		board,
		{
			latest: (run: string) => {
				asked.push(run)
				return Effect.map(answer(), (turn): HostTurn => ({ ...turn, asks: false }))
			},
		},
		Effect.sync(() => void starts++),
	)
	if (tasks === undefined || heard === undefined) {
		throw new Error("no clocks")
	}
	return { board, tasks, heard, asked, starts: () => starts }
}

describe("the clocks of bots that live in Kira", () => {
	it("has none without a host", () => {
		assert.deepStrictEqual(makeBotClocks(makeBoard(memory()), undefined, Effect.void), [])
	})

	it.effect("starts a task's chat when it is due, and asks after it until the bot answers", () =>
		Effect.gen(function* () {
			const { board, tasks, heard, asked, starts } = setUp()
			assert.strictEqual(yield* tasks.nextDue(MONDAY_8), NINE)
			assert.strictEqual(yield* heard.nextDue(MONDAY_8), null)
			yield* tasks.tend(NINE)
			assert.strictEqual(starts(), 1)
			const [chat] = board.tasks.of(MAX, ADA).map((task) => task.lastChat)
			// waiting for its run: the answers clock keeps time, though there is nothing to ask yet
			assert.strictEqual(yield* heard.nextDue(NINE), NINE + ASK_EVERY)
			yield* heard.tend(NINE + ASK_EVERY)
			assert.deepStrictEqual(asked, [])
			board.hosted.attach(chat ?? "", "sesn_1", NINE + 1000)
			yield* heard.tend(NINE + 5 * ASK_EVERY)
			assert.deepStrictEqual(asked, ["sesn_1"])
			assert.deepStrictEqual(toldOf(board), ["Nothing is due today."])
			assert.strictEqual(yield* heard.nextDue(NINE), null)
		}),
	)

	it.effect(
		"waits while the bot works, and tells its person it said nothing once it waited too long",
		() =>
			Effect.gen(function* () {
				const { board, tasks, heard } = setUp(() => Effect.succeed({ turn: "working", said: null }))
				yield* tasks.tend(NINE)
				const [chat] = board.tasks.of(MAX, ADA).map((task) => task.lastChat)
				board.hosted.attach(chat ?? "", "sesn_1", NINE + 1000)
				yield* heard.tend(NINE + ASK_EVERY)
				assert.deepStrictEqual(toldOf(board), [])
				yield* heard.tend(NINE + GIVE_UP_AFTER + 1)
				assert.deepStrictEqual(toldOf(board), ["It finished without saying anything."])
			}),
	)

	it.effect("asks a host that can't be reached again next time", () =>
		Effect.gen(function* () {
			const { board, tasks, heard, asked } = setUp(() =>
				Effect.fail(new CheckfuError({ status: 503, message: "down" })),
			)
			yield* tasks.tend(NINE)
			const [chat] = board.tasks.of(MAX, ADA).map((task) => task.lastChat)
			board.hosted.attach(chat ?? "", "sesn_1", NINE + 1000)
			yield* heard.tend(NINE + ASK_EVERY)
			yield* heard.tend(NINE + 2 * ASK_EVERY)
			assert.strictEqual(asked.length, 2)
			assert.deepStrictEqual(toldOf(board), [])
		}),
	)
})
