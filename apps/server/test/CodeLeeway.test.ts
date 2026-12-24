import { makeBoard } from "@kira/board/Board"
import { leewayOf } from "@kira/board/CodeSessions"
import type { CodeSession, LeewayWhileGoing } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { WhileRunning } from "../src/Checkfu.ts"
import { moveLeeway, withLeeway } from "../src/CodeLeeway.ts"
import { sendNext } from "../src/CodeWaitingSend.ts"

// What a session may do is what its person said last, on the board and at the host, whatever the host
// answers and whoever sends the message that begins the next turn.

const ADA = "ada@example.com"
const SESSION = `code_${"a".repeat(32)}`
const RUN = "cf_1"

/** How the host answers one change: it takes it, takes it and the answer is lost, or does not. */
type Answer = "takes" | "lost" | 400 | 404 | 409

const setUp = (
	stands: LeewayWhileGoing = "works",
	life: "idle" | "working" | "waiting" = "idle",
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.code.host(
		{ id: SESSION, title: "Go", prompt: "Build it", model: "m" },
		person(ADA, 2),
		"k1",
	)
	board.code.attach(SESSION, RUN, person(ADA, 3), "k2")
	board.code.stood(SESSION, life, 4)
	board.code.moved(SESSION, stands, 5)
	/** the changes answered so, in turn; those after them are taken */
	const answers: Array<Answer> = []
	/** what a change waits for before the host answers it */
	const gates: Array<Deferred.Deferred<void>> = []
	const at = { host: stands }
	const heard: Array<string> = []
	const plain = {
		allow: (_run: string, may: Pick<CodeSession, "mode" | "asks">) =>
			Effect.gen(function* () {
				const gate = gates.shift()
				const answer = answers.shift() ?? "takes"
				if (gate !== undefined) {
					yield* Deferred.await(gate)
				}
				if (answer === "takes" || answer === "lost") {
					const now = leewayOf(may)
					assert.notStrictEqual(now, "only_asks")
					at.host = now === "only_asks" ? at.host : now
				}
				if (answer !== "takes") {
					return yield* new CheckfuError({
						status: answer === "lost" ? 504 : answer,
						message: "no",
					})
				}
			}),
		tellContext: () => Effect.void,
		message: (
			_run: string,
			text: string,
			_pictures: ReadonlyArray<unknown> = [],
			_once?: string,
			_whileRunning?: WhileRunning,
		) => Effect.sync(() => (heard.push(`${text}, as ${at.host}`), "asked" as const)),
	}
	const host = withLeeway(board, plain)
	const now = () => {
		const session = board.code.get(SESSION)
		return session === undefined ? [] : [leewayOf(session), session.nextLeeway]
	}
	return {
		board,
		host,
		answers,
		gates,
		at,
		heard,
		now,
		pick: (to: LeewayWhileGoing) => moveLeeway(board, host, SESSION, to),
	}
}

describe("what a session may do by itself", () => {
	for (const [first, second] of [
		["works", "asks_first"],
		// back to how it stood: the first is on its way, so there is something to take back
		["works", "plans_first"],
	] as const) {
		it.effect(`is ${second} when that is picked while ${first} is still on its way`, () =>
			Effect.gen(function* () {
				const { at, gates, now, pick } = setUp("plans_first")
				const gate = yield* Deferred.make<void>()
				gates.push(gate)
				const one = yield* Effect.forkChild(pick(first), { startImmediately: true })
				const two = yield* Effect.forkChild(pick(second), { startImmediately: true })
				yield* Deferred.succeed(gate, undefined)
				assert.isTrue(yield* Fiber.join(one))
				assert.isTrue(yield* Fiber.join(two))
				assert.strictEqual(at.host, second)
				assert.deepStrictEqual(now(), [second, null])
			}),
		)
	}

	it.effect("is put back before the next turn when the host took a change it never confirmed", () =>
		Effect.gen(function* () {
			const { answers, at, heard, host, now, pick } = setUp("plans_first")
			answers.push("lost")
			assert.isFalse(yield* pick("works"))
			assert.strictEqual(at.host, "works")
			assert.strictEqual(now()[0], "plans_first")
			yield* host.message(RUN, "Go on")
			assert.deepStrictEqual(heard, ["Go on, as plans_first"])
			assert.deepStrictEqual(now(), ["plans_first", null])
		}),
	)

	it.effect("is still to be what was picked before, when a later pick is not taken", () =>
		Effect.gen(function* () {
			const { answers, board, now, pick } = setUp("works")
			board.code.moveNext(SESSION, "plans_first")
			answers.push(400)
			assert.isFalse(yield* pick("asks_first"))
			assert.deepStrictEqual(now(), ["works", "plans_first"])
		}),
	)

	it.effect("holds back every message, whoever sends it, until the host has the change", () =>
		Effect.gen(function* () {
			const { answers, board, heard, host } = setUp("works")
			board.code.moveNext(SESSION, "plans_first")
			board.codeWaiting.add({ id: "w1", session: SESSION, text: "waiting" }, person(ADA, 6))
			for (const whileRunning of [undefined, "queue", "steer"] as const) {
				answers.push(400)
				const failed = yield* Effect.flip(host.message(RUN, "Go", [], undefined, whileRunning))
				assert.strictEqual(failed.status, 424)
			}
			answers.push(400)
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 7), "refused")
			assert.deepStrictEqual(heard, [])
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 8), "sent")
			assert.deepStrictEqual(heard, ["waiting, as plans_first"])
		}),
	)

	it.effect("lets words into the turn that runs, and none that would begin the next", () =>
		Effect.gen(function* () {
			const { answers, board, heard, host } = setUp("works", "working")
			board.code.moveNext(SESSION, "plans_first")
			answers.push(409, 409, 409)
			yield* host.message(RUN, "Also this", [], undefined, "steer")
			yield* Effect.flip(host.message(RUN, "Merge", [], undefined, "queue"))
			yield* Effect.flip(host.message(RUN, "Comments"))
			assert.deepStrictEqual(heard, ["Also this, as works"])
		}),
	)

	it.effect("is left to the message to find that the host has the session no more", () =>
		Effect.gen(function* () {
			const { answers, board, heard, host } = setUp("works")
			board.code.moveNext(SESSION, "plans_first")
			answers.push(404)
			yield* host.message(RUN, "Go")
			assert.strictEqual(heard.length, 1)
		}),
	)
})
