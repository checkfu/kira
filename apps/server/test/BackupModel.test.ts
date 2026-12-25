import { assert, describe, it } from "@effect/vitest"
import { BACK_AFTER } from "@kira/board/BotBackups"
import type { Move } from "@kira/board/BotBackups"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import { BACK_AGAIN, backClock, onBackup } from "../src/BackupModel.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A conversation whose model gave out does the turn on its bot's next backup: once, whatever answer
// is lost, and never past the bot's limit.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 11, 15, 8, 0)
const DOWN = { kind: "model_overloaded_error", said: "House returned 529: Overloaded" }

const setUp = (backups: ReadonlyArray<string> = ["house/b", "house/c"]) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "M", instructions: "", model: "house/a" },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "sesn_1", 5)
	board.hosted.edit(MAX, { backups }, person(ADA, 6))
	/** the host: which model the session runs on, what it was sent, and what it refuses once */
	const host = {
		model: "house/a",
		sent: [] as Array<{ readonly turn: number; readonly move: Move }>,
		refuses: [] as Array<{ readonly at: "runOn" | "goOnWith"; readonly status: number }>,
		turn: "ready" as HostTurn["turn"],
	}
	const answers = (at: "runOn" | "goOnWith") =>
		Effect.suspend(() => {
			const next = host.refuses[0]
			if (next?.at !== at) {
				return Effect.void
			}
			host.refuses.shift()
			return Effect.fail(new CheckfuError({ status: next.status, message: "No" }))
		})
	const checkfu = {
		runsOn: () => Effect.sync(() => host.model),
		runOn: (_run: string, model: string) =>
			Effect.andThen(
				answers("runOn"),
				Effect.sync(() => {
					host.model = model
				}),
			),
		goOnWith: (_run: string, turn: number, move: Move) =>
			Effect.andThen(
				Effect.sync(() => {
					// the host takes a turn's message once
					if (!host.sent.some((each) => each.turn === turn)) {
						host.sent.push({ turn, move })
					}
				}),
				answers("goOnWith"),
			),
		modelsBeside: () => Effect.succeed(["house/a", "house/b", "house/c"]),
		prices: Effect.succeed(
			new Map([
				["house/a", 10],
				["house/b", null],
				["house/c", 4],
			]),
		),
		latest: () => Effect.sync((): HostTurn => ({ turn: host.turn, said: null, asks: false })),
	}
	const goes = (turn: number, failed = DOWN, now = T0) =>
		onBackup(board, checkfu, { chat: CHAT, run: "sesn_1" }, now)(failed, turn)
	return { board, host, goes, clock: backClock(board, checkfu) }
}

describe("a turn whose model gave out", () => {
	it.effect("is done on the next backup, then the one after, and then its person is told", () =>
		Effect.gen(function* () {
			const { host, goes } = setUp()
			assert.strictEqual(yield* goes(7), "carried")
			assert.strictEqual(yield* goes(9), "carried")
			assert.strictEqual(yield* goes(11), "not")
			assert.deepStrictEqual(host.sent, [
				{ turn: 7, move: { was: "house/a", model: "house/b" } },
				{ turn: 9, move: { was: "house/b", model: "house/c" } },
			])
		}),
	)

	it.effect("goes to one model and is sent once, when the answer to either call was lost", () =>
		Effect.gen(function* () {
			for (const at of ["runOn", "goOnWith"] as const) {
				const { host, goes } = setUp()
				host.refuses.push({ at, status: 503 })
				yield* Effect.flip(goes(7))
				assert.strictEqual(yield* goes(7), "carried")
				assert.strictEqual(host.model, "house/b")
				assert.deepStrictEqual(host.sent, [{ turn: 7, move: { was: "house/a", model: "house/b" } }])
			}
		}),
	)

	it.effect("is left to what its person wrote since", () =>
		Effect.gen(function* () {
			const { board, host, goes } = setUp()
			host.refuses.push({ at: "runOn", status: 409 })
			assert.strictEqual(yield* goes(7), "carried")
			assert.deepStrictEqual(host.sent, [])
			assert.isNull(board.botBackups.nextBack())
		}),
	)

	it.effect("passes over a model the host will not run, and one of another provider", () =>
		Effect.gen(function* () {
			const { host, goes } = setUp(["other/x", "house/b", "house/c"])
			host.refuses.push({ at: "runOn", status: 400 })
			assert.strictEqual(yield* goes(7), "carried")
			assert.deepStrictEqual(host.sent, [{ turn: 7, move: { was: "house/a", model: "house/c" } }])
		}),
	)

	it.effect("stays failed where it was a refusal, a bad request, or there is no backup", () =>
		Effect.gen(function* () {
			const { host, goes } = setUp()
			const bad = { kind: "model_request_failed_error", said: "House returned 400: Bad tool" }
			assert.strictEqual(yield* goes(7, bad), "not")
			assert.strictEqual(yield* setUp([]).goes(7), "not")
			assert.strictEqual(host.model, "house/a")
			assert.deepStrictEqual(host.sent, [])
		}),
	)

	it.effect(
		"with a limit, goes only to a model whose cost can be held to it, and not past it",
		() =>
			Effect.gen(function* () {
				const { board, host, goes } = setUp()
				const limit = 5_000_000
				const whose = { bot: MAX, agent: "agent_1" }
				board.hosted.edit(MAX, { limit }, person(ADA, T0))
				board.botBudgets.kept(whose, { budget: "bdg_1", limit, spent: 0 }, T0)
				assert.strictEqual(yield* goes(7), "carried")
				assert.strictEqual(host.model, "house/c")
				const reached = setUp()
				reached.board.hosted.edit(MAX, { limit }, person(ADA, T0))
				reached.board.botBudgets.kept(whose, { budget: "bdg_1", limit, spent: limit }, T0)
				assert.strictEqual(yield* reached.goes(7), "not")
				assert.strictEqual(reached.host.model, "house/a")
			}),
	)
})

describe("a conversation on a backup", () => {
	it.effect("goes back to its own model after an hour, between turns", () =>
		Effect.gen(function* () {
			const { host, goes, clock } = setUp()
			yield* goes(7)
			const due = T0 + BACK_AFTER
			assert.strictEqual(yield* clock.nextDue(T0), due)
			yield* clock.tend(due - 1)
			assert.strictEqual(host.model, "house/b")
			// at work: tried again later
			host.refuses.push({ at: "runOn", status: 409 })
			host.turn = "working"
			yield* clock.tend(due)
			assert.strictEqual(yield* clock.nextDue(due), due + BACK_AGAIN)
			yield* clock.tend(due + BACK_AGAIN)
			assert.strictEqual(host.model, "house/a")
			assert.isNull(yield* clock.nextDue(due))
		}),
	)

	it.effect("is let go of where its run is closed or gone", () =>
		Effect.gen(function* () {
			for (const [status, turn] of [
				[409, "ended"],
				[404, "ready"],
			] as const) {
				const { host, goes, clock } = setUp()
				yield* goes(7)
				host.refuses.push({ at: "runOn", status })
				host.turn = turn
				yield* clock.tend(T0 + BACK_AFTER)
				assert.isNull(yield* clock.nextDue(T0 + BACK_AFTER))
			}
		}),
	)
})
