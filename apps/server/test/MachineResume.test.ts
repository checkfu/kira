import { makeBoard } from "@kira/board/Board"
import { RESUME_LATE_MOST, UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect } from "effect"
import { TestClock } from "effect/testing"
import type { SayAsked } from "../src/Machine.ts"
import { makeMachineWaiting } from "../src/MachineWaiting.ts"
import type { Said } from "../src/Relay.ts"
import { makeScheduler } from "../src/Scheduler.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// The alarm of a session that goes on after its plan's limit: rung at its time, through a machine that
// is away, an answer that is lost and a server that starts again, it says one thing once.

const ADA = "ada@example.com"
const MINI = `machine_${"a".repeat(32)}`
const ID = "code_1"
const MINUTE = 60_000
const RESETS = 60 * MINUTE
const ada = (at: number) => person(ADA, at)
const SENT: SayAsked = { _tag: "Answered", outcome: "sent" }

const world = (answers: Array<SayAsked>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	board.machines.saidAcp(MINI, true)
	board.code.start({ id: ID, title: "Go", machine: MINI, harness: "acp" }, ada(3), "s")
	board.code.placed(ID, "agent", ada(4), "p")
	board.code.said(
		ID,
		[
			{
				seq: 1,
				id: "e1",
				type: "session.error",
				at: "2027-01-01T00:00:00Z",
				text: "Used up.",
				tool: null,
				toolId: null,
				kind: "plan_limit",
				isError: true,
				tokens: 0,
				resets: RESETS,
			},
		],
		ada(5),
	)
	board.code.told(ID, "idle", ada(6), 6)
	const said: Array<Said & { readonly at: number }> = []
	/** The server as it starts: what it keeps in memory is new, and the board is what it was. */
	const server = () =>
		makeScheduler({ get: Effect.succeed(null), set: () => Effect.void, clear: Effect.void }, [
			makeMachineWaiting(
				board,
				{
					online: () => Effect.succeed(true),
					say: (_, __, what) =>
						Effect.map(Clock.currentTimeMillis, (at) => {
							said.push({ ...what, at })
							return answers.shift() ?? SENT
						}),
				},
				(work) => work,
			).resumes,
		])
	/** Rings every half minute until a moment. */
	const until = (scheduler: ReturnType<typeof server>, end: number) =>
		Effect.gen(function* () {
			while ((yield* Clock.currentTimeMillis) < end) {
				yield* TestClock.adjust(MINUTE / 2)
				yield* scheduler.ring
			}
		})
	const told = () => JSON.stringify(board.notices.inbox(ADA).entries)
	return { board, said, server, until, told }
}

describe("the alarm of a session that goes on after its plan's limit", () => {
	it.effect("says it once, at its time, as kira's own word", () =>
		Effect.gen(function* () {
			const { board, said, server, until } = world([])
			const scheduler = server()
			yield* until(scheduler, 2 * MINUTE)
			board.codeWaiting.resume(ID, RESETS, ada(2 * MINUTE))
			yield* until(scheduler, 3 * RESETS)
			assert.deepStrictEqual(
				said.map(({ at, mode, kira, byItself }) => ({ at, mode, kind: kira?.kind, byItself })),
				[{ at: RESETS, mode: "rest", kind: "carried-on", byItself: true }],
			)
			assert.isNull(board.code.get(ID)?.resumesAt)
		}),
	)

	it.effect("says nothing unasked, nor once it is called off", () =>
		Effect.gen(function* () {
			const { board, said, server, until } = world([])
			const scheduler = server()
			board.codeWaiting.resume(ID, RESETS, ada(10))
			yield* until(scheduler, RESETS - MINUTE)
			board.codeWaiting.resume(ID, null, ada(RESETS - MINUTE))
			yield* until(scheduler, 3 * RESETS)
			assert.deepStrictEqual(said, [])
		}),
	)

	it.effect("is tried again under one name while its machine is away or its answer was lost", () =>
		Effect.gen(function* () {
			const { board, said, server, until } = world([{ _tag: "Offline" }, { _tag: "Unanswered" }])
			board.codeWaiting.resume(ID, RESETS, ada(10))
			yield* until(server(), RESETS + MINUTE)
			assert.strictEqual(said.length, 2)
			// the server starts again while nobody knows whether it arrived
			yield* until(server(), 3 * RESETS)
			assert.strictEqual(said.length, 3)
			assert.strictEqual(new Set(said.map(({ id }) => id)).size, 1)
			assert.isAtLeast((said[2]?.at ?? 0) - (said[1]?.at ?? 0), UNSURE_AFTER)
			assert.deepStrictEqual(board.codeWaiting.resumes(), [])
		}),
	)

	it.effect("is given up an hour late, and its person is told", () =>
		Effect.gen(function* () {
			const { board, said, server, until, told } = world(
				Array.from({ length: 500 }, (): SayAsked => ({ _tag: "Offline" })),
			)
			board.codeWaiting.resume(ID, RESETS, ada(10))
			yield* until(server(), RESETS + RESUME_LATE_MOST + 2 * MINUTE)
			const tries = said.length
			assert.isNull(board.code.get(ID)?.resumesAt)
			assert.include(told(), "its computer was away")
			yield* until(server(), 4 * RESETS)
			assert.strictEqual(said.length, tries)
		}),
	)
})
