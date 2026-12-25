import { makeBoard } from "@kira/board/Board"
import { monthOf } from "@kira/board/BotBudgets"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { TOLD_AFTER } from "../src/Backoff.ts"
import { BUDGET_AGAIN_AFTER, makeBotBudgetClock, SEND_AGAIN_AFTER } from "../src/BotBudgetClock.ts"
import { usedBy } from "../src/BotUse.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { Board, Host as HostService } from "../src/Services.ts"
import { SETTLED_AFTER } from "../src/SessionCosts.ts"
import type { AgentBudget } from "../src/Checkfu.ts"

// A bot's monthly limit is carried to the agent service, read there once its turns end, and taken
// away there: each tried again when the service could not be asked.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const FIVE = 5_000_000
const T = Date.UTC(2026, 11, 15, 8, 0)

/** What the service says: how much is spent, and the status it refuses with, if it does. */
interface Host {
	spent: number
	/** whether a request had no price, so it refuses the rest */
	unpriced: boolean
	refuses: number | null
}

/** How the bot stands, by the service's word. */
interface Turn {
	now: "ready" | "working"
	/** the runs whose turn stopped to ask for a yes: nothing is sent to them */
	asking?: ReadonlySet<string>
}

const setUp = Effect.gen(function* () {
	const sql = memory()
	const board = makeBoard(sql)
	const ada = (at: number) => person(ADA, at)
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" }, ada(2), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, ada(4))
	const asked: Array<AgentBudget | string> = []
	const host: Host = { spent: 0, unpriced: false, refuses: null }
	const answer = <A>(value: A) =>
		Effect.suspend(() =>
			host.refuses === null
				? Effect.succeed(value)
				: Effect.fail(new CheckfuError({ status: host.refuses, message: "no" })),
		)
	let limit = 0
	const sent: Array<string> = []
	/** how the bot stands by the host's word */
	const turn: Turn = { now: "ready" }
	const [clock, waits] = yield* makeBotBudgetClock(Effect.void).pipe(
		Effect.provide([
			Layer.succeed(Board, board),
			Layer.mock(HostService)({
				setBudget: ({ agent, name, limit: to, budget }) => {
					asked.push({ agent, name, limit: to, budget })
					limit = to
					return answer({
						budget: "bdg_1",
						limit: to,
						spent: host.spent,
						unpriced: host.unpriced,
						over: false,
					})
				},
				readBudget: (budget) => {
					asked.push(`read ${budget}`)
					return answer({ budget, limit, spent: host.spent, unpriced: host.unpriced, over: false })
				},
				dropBudget: (budget) => {
					asked.push(`drop ${budget}`)
					return answer(undefined)
				},
				latest: (run) =>
					Effect.sync(() => ({ turn: turn.now, said: null, asks: turn.asking?.has(run) === true })),
				message: (_run, text) =>
					Effect.sync(() => {
						sent.push(text)
						return "asked" as const
					}),
			}),
		]),
	)
	if (clock === undefined || waits === undefined) {
		return yield* Effect.die("no clock")
	}
	const set = (to: number | null, at: number) => board.hosted.edit(MAX, { limit: to }, ada(at))
	const stands = (at: number) => board.botBudgets.standing(MAX, at)._tag
	return { board, sql, clock, waits, host, asked, sent, turn, set, stands }
})

describe("a bot's monthly limit on the agent service", () => {
	it.effect("is told once, changed under its own name, and taken away", () =>
		Effect.gen(function* () {
			const { clock, asked, set, stands } = yield* setUp
			assert.strictEqual(yield* clock.nextDue(T), null)
			set(FIVE, T)
			assert.strictEqual(yield* clock.nextDue(T), 0)
			yield* clock.tend(T)
			assert.deepStrictEqual([stands(T), yield* clock.nextDue(T)], ["Within", null])
			set(2 * FIVE, T + 1)
			yield* clock.tend(T + 1)
			set(null, T + 2)
			yield* clock.tend(T + 2)
			const max = { agent: "agent_host_1", name: "Max" }
			assert.deepStrictEqual(asked, [
				{ ...max, limit: FIVE, budget: null },
				{ ...max, limit: 2 * FIVE, budget: "bdg_1" },
				"drop bdg_1",
			])
			assert.deepStrictEqual([stands(T), yield* clock.nextDue(T)], ["None", null])
		}),
	)

	it.effect(
		"that the service would not take is told again a minute on, and one it lost is made anew",
		() =>
			Effect.gen(function* () {
				const { clock, asked, host, set, stands } = yield* setUp
				set(FIVE, T)
				host.refuses = 503
				yield* clock.tend(T)
				assert.deepStrictEqual(
					[stands(T), yield* clock.nextDue(T)],
					["Setting", T + BUDGET_AGAIN_AFTER],
				)
				yield* clock.tend(T + 1)
				assert.strictEqual(asked.length, 1)
				host.refuses = null
				yield* clock.tend(T + BUDGET_AGAIN_AFTER)
				assert.strictEqual(stands(T), "Within")
				// archived there since: the change is refused, and the next ring makes another
				host.refuses = 409
				set(2 * FIVE, T + 100_000)
				yield* clock.tend(T + 100_000)
				host.refuses = null
				yield* clock.tend(T + 100_001)
				assert.deepInclude(asked.at(-1), { limit: 2 * FIVE, budget: null })
				assert.strictEqual(stands(T + 100_001), "Within")
			}),
	)

	it.effect(
		"that the service keeps refusing is asked less and less, and its person is told in words at the fifth",
		() =>
			Effect.gen(function* () {
				const { board, sql, clock, asked, host, set } = yield* setUp
				set(FIVE, T)
				host.refuses = 400
				let at = T
				const gaps: Array<number> = []
				for (let tried = 1; tried <= 7; tried += 1) {
					const pulse = board.pulse()
					yield* clock.tend(at)
					// the notice writes no change line: the pages are told by the pulse moving
					if (tried === TOLD_AFTER) {
						assert.isAbove(board.pulse(), pulse)
					}
					const due = (yield* clock.nextDue(at)) ?? at
					gaps.push((due - at) / 60_000)
					// nothing is said before the fifth
					assert.strictEqual(toldTo(sql, ADA).join(" ").includes("5 tries"), tried >= 5)
					at = due
				}
				// a minute, then twice that, to an hour
				assert.deepStrictEqual(gaps, [1, 2, 4, 8, 16, 32, 60])
				assert.strictEqual(asked.length, 7)
				// said once, in words that open the bot
				assert.strictEqual(toldTo(sql, ADA).join(" ").split("after 5 tries").length - 1, 1)
				// taken at last, it is asked in a minute again from the start
				host.refuses = null
				yield* clock.tend(at)
				set(2 * FIVE, at + 1)
				host.refuses = 400
				yield* clock.tend(at + 1)
				assert.strictEqual(((yield* clock.nextDue(at + 1)) ?? 0) - (at + 1), BUDGET_AGAIN_AFTER)
			}),
	)

	it.effect(
		"is read after a turn of the bot's, and while it is stopped the clock rings as the month turns",
		() =>
			Effect.gen(function* () {
				const { board, clock, asked, host, set, stands } = yield* setUp
				set(FIVE, T)
				yield* clock.tend(T)
				board.botBudgets.look(CHAT, T + 5000)
				assert.strictEqual(yield* clock.nextDue(T), T + 5000)
				host.spent = FIVE
				yield* clock.tend(T + 5000)
				assert.strictEqual(asked.at(-1), "read bdg_1")
				assert.strictEqual(stands(T + 5000), "Reached")
				const { to } = monthOf(T)
				assert.strictEqual(yield* clock.nextDue(T + 5001), to)
				assert.strictEqual(yield* clock.nextDue(to), null)
				assert.strictEqual(stands(to), "Within")
			}),
	)

	it.effect("stops the bot once a request had no price, and a raise lets what waited go", () =>
		Effect.gen(function* () {
			const { board, clock, host, set, stands } = yield* setUp
			board.hosted.attach(CHAT, "sesn_1", 5)
			board.hosted.stood(CHAT, "idle", 6)
			set(FIVE, T)
			yield* clock.tend(T)
			board.botBudgets.look(CHAT, T + 5000)
			host.unpriced = true
			yield* clock.tend(T + 5000)
			assert.strictEqual(stands(T + 5000), "Reached")
			board.codeWaiting.add(
				{ id: "w_1", session: CHAT, text: "Go on", held: "limit" },
				person(ADA, T + 5001),
			)
			assert.deepStrictEqual(board.codeWaiting.chatsToSend(9), [])
			host.unpriced = false
			set(FIVE + 1_000_000, T + 5002)
			yield* clock.tend(T + 5002)
			assert.strictEqual(stands(T + 5002), "Within")
			assert.strictEqual(board.codeWaiting.chatsToSend(9).length, 1)
		}),
	)

	it.effect("is told less for the month's pictures, and the whole again as the month turns", () =>
		Effect.gen(function* () {
			const { board, sql, clock, asked, host, set } = yield* setUp
			set(FIVE, T)
			yield* clock.tend(T)
			assert.isNull(yield* clock.nextDue(T))
			sql.run(
				`INSERT INTO bot_pictures (id, session, bot, person, name, prompt, shape, quality, model, state, micros, size, at)
				VALUES ('pic_1', ?, ?, ?, 'H.png', 'H', 'square', 'low', 'm', 'made', 400000, 9, ?)`,
				CHAT,
				MAX,
				ADA,
				T,
			)
			// a turn that ended is still to be read once it was told
			board.botBudgets.look(CHAT, T + 5000)
			yield* clock.tend(T + 1)
			assert.deepInclude(asked.at(-1), { limit: FIVE - 400_000, budget: "bdg_1" })
			assert.strictEqual(yield* clock.nextDue(T + 2), T + 5000)
			host.spent = FIVE - 400_000
			yield* clock.tend(T + 5000)
			assert.isTrue(board.botBudgets.stopped(MAX, T + 5000))
			const { to } = monthOf(T)
			assert.strictEqual(yield* clock.nextDue(T + 5001), to)
			host.spent = 0
			yield* clock.tend(to)
			assert.deepInclude(asked.at(-1), { limit: FIVE, budget: "bdg_1" })
			assert.isNull(yield* clock.nextDue(to))
		}),
	)

	it.effect("is read after a turn though counting what it used was cut off", () =>
		Effect.gen(function* () {
			const { board, clock, set } = yield* setUp
			set(FIVE, T)
			yield* clock.tend(T)
			const host = { used: () => Effect.never, turnCosts: () => Effect.never }
			const counting = yield* Effect.forkChild(usedBy(host, board, CHAT, "sesn_1"))
			yield* Effect.yieldNow
			yield* Fiber.interrupt(counting)
			assert.strictEqual(
				board.botBudgets.nextLook(),
				(yield* Clock.currentTimeMillis) + SETTLED_AFTER,
			)
		}),
	)

	it.effect(
		"chats that cannot be sent to are tried less and less, and do not keep the rest from going",
		() =>
			Effect.gen(function* () {
				const { board, clock, waits, sent, turn, set } = yield* setUp
				const stuck = Array.from(
					{ length: 12 },
					(_, at) => `chat_${String(at + 2).padStart(8, "0")}`,
				)
				const all = [CHAT, ...stuck]
				for (const [at, chat] of all.entries()) {
					if (chat !== CHAT) {
						board.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, person(ADA, 4))
					}
					board.hosted.attach(chat, `sesn_${at}`, 5)
					// the free one was at rest last: the stuck ones come first
					board.hosted.stood(chat, "idle", chat === CHAT ? 100 : 6 + at)
				}
				// the twelve older ones wait on a yes of their agent's; the thirteenth is free to go
				turn.asking = new Set(stuck.map((_, at) => `sesn_${at + 1}`))
				set(FIVE, T)
				yield* clock.tend(T)
				for (const chat of all) {
					board.codeWaiting.add(
						{ id: `w_${chat}`, session: chat, text: chat, held: "limit" },
						person(ADA, T),
					)
				}
				set(2 * FIVE, T + 1)
				yield* clock.tend(T + 1)
				yield* waits.tend(T + 2)
				yield* waits.tend(T + 2 + 5000)
				// the one that can go went, though twelve before it could not
				assert.deepStrictEqual(sent, [CHAT])
				// and the others are asked after less and less often, until it is an hour between
				let at = T + 2 + 5000
				for (let tried = 0; tried < 40; tried += 1) {
					const due = (yield* waits.nextDue(at)) ?? at
					at = Math.max(at, due)
					yield* waits.tend(at)
				}
				assert.isAtLeast(((yield* waits.nextDue(at)) ?? at) - at, 30 * 60_000)
			}),
	)

	it.effect("raised, what was written at it goes in order, one a turn, each once", () =>
		Effect.gen(function* () {
			const { board, clock, waits, host, sent, turn, set } = yield* setUp
			board.hosted.attach(CHAT, "sesn_1", 5)
			board.hosted.stood(CHAT, "idle", 6)
			host.spent = FIVE
			set(FIVE, T)
			yield* clock.tend(T)
			for (const id of ["one", "two"]) {
				board.codeWaiting.add({ id, session: CHAT, text: id, held: "limit" }, person(ADA, T))
			}
			assert.strictEqual(yield* waits.nextDue(T), null)
			set(2 * FIVE, T + 1)
			yield* clock.tend(T + 1)
			yield* waits.tend(T + 2)
			assert.deepStrictEqual(sent, ["one"])
			// at work on it: the other waits for its turn
			turn.now = "working"
			yield* waits.tend(T + 2 + SEND_AGAIN_AFTER)
			assert.deepStrictEqual(sent, ["one"])
			turn.now = "ready"
			board.hosted.stood(CHAT, "idle", T + 3)
			yield* waits.tend(T + 2 + 2 * SEND_AGAIN_AFTER)
			assert.deepStrictEqual(sent, ["one", "two"])
			assert.strictEqual(yield* waits.nextDue(T + 4), null)
		}),
	)
})
