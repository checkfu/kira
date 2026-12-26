import { makeBoard } from "@kira/board/Board"
import { leewayOf } from "@kira/board/CodeSessions"
import type { LeewayWhileGoing } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { Checkfu } from "../src/Checkfu.ts"
import { isHeldBack, moveLeeway, moveModel, withLeeway } from "../src/CodeLeeway.ts"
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
	/** the model changes answered so, in turn, and the model the host has it on */
	const models: Array<Answer> = []
	const on = { model: "m" }
	const plain: Pick<
		Checkfu,
		"allow" | "runOn" | "tellContext" | "message" | "carryOn" | "credentials"
	> = {
		credentials: () => Effect.succeed([]),
		allow: (_run, may) =>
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
		runOn: (_run, model) =>
			Effect.suspend(() => {
				const answer = models.shift() ?? "takes"
				if (answer === "takes" || answer === "lost") {
					on.model = model
				}
				return answer === "takes"
					? Effect.void
					: Effect.fail(
							new CheckfuError({ status: answer === "lost" ? 504 : answer, message: "no" }),
						)
			}),
		tellContext: () => Effect.void,
		message: (_run, text) =>
			Effect.sync(() => {
				heard.push(`${text}, as ${at.host}`)
				return "asked"
			}),
		carryOn: () =>
			Effect.sync(() => {
				heard.push(`carried on, as ${at.host} on ${on.model}`)
			}),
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
		models,
		on,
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

// SEEN on a stage: a model picked while a session was carried on by itself, turn after turn, held for
// none of those turns; what it may do without asking came the same way
describe("a session carried on after a turn that ended at the service's cap", () => {
	it.effect("goes on with what its person said during that turn", () =>
		Effect.gen(function* () {
			const seen = setUp("works", "working")
			yield* seen.pick("asks_first")
			yield* moveModel(seen.board, seen.host, SESSION, "m2")
			assert.strictEqual(seen.at.host, "works")
			yield* seen.host.carryOn(RUN, 1)
			assert.deepStrictEqual(seen.heard, ["carried on, as asks_first on m2"])
			assert.deepStrictEqual(seen.now(), ["asks_first", null])
		}),
	)

	it.effect("does not go on while the service has not made the change, and does once it has", () =>
		Effect.gen(function* () {
			const seen = setUp("works", "working")
			yield* seen.pick("asks_first")
			seen.answers.push(400, "lost")
			assert.isTrue(isHeldBack(yield* Effect.flip(seen.host.carryOn(RUN, 1))))
			assert.isTrue(isHeldBack(yield* Effect.flip(seen.host.carryOn(RUN, 1))))
			assert.deepStrictEqual(seen.heard, [])
			yield* seen.host.carryOn(RUN, 1)
			assert.deepStrictEqual(seen.heard, ["carried on, as asks_first on m"])
		}),
	)
})

describe("the model a session runs on", () => {
	const modelOf = ({ board }: ReturnType<typeof setUp>) => {
		const session = board.code.get(SESSION)
		return [session?.model, session?.nextModel]
	}

	it.effect(
		"is the one its person picked during a turn, from the message that begins the next",
		() =>
			Effect.gen(function* () {
				const seen = setUp("works", "working")
				yield* moveModel(seen.board, seen.host, SESSION, "m2")
				assert.strictEqual(seen.on.model, "m")
				seen.board.code.stood(SESSION, "idle", 9)
				yield* seen.host.message(RUN, "Go on")
				assert.deepStrictEqual([seen.on.model, ...modelOf(seen)], ["m2", "m2", null])
				assert.strictEqual(seen.heard.length, 1)
			}),
	)

	it.effect("holds the message back while the service has not said, and asks again", () =>
		Effect.gen(function* () {
			const seen = setUp()
			seen.models.push("lost", "lost")
			// it may have taken it: the pick stands, and is made sure of before the next turn
			assert.isTrue(yield* moveModel(seen.board, seen.host, SESSION, "m2"))
			assert.deepStrictEqual(modelOf(seen), ["m", "m2"])
			assert.strictEqual((yield* Effect.flip(seen.host.message(RUN, "Go on"))).status, 424)
			assert.deepStrictEqual(seen.heard, [])
			yield* seen.host.message(RUN, "Go on")
			assert.deepStrictEqual([seen.on.model, ...modelOf(seen)], ["m2", "m2", null])
		}),
	)

	it.effect("goes on with the one it had where the service refuses the other", () =>
		Effect.gen(function* () {
			const seen = setUp("works", "working")
			yield* moveModel(seen.board, seen.host, SESSION, "m2")
			seen.board.code.stood(SESSION, "idle", 9)
			seen.models.push(400)
			yield* seen.host.message(RUN, "Go on")
			assert.deepStrictEqual([seen.on.model, ...modelOf(seen)], ["m", "m", null])
			assert.strictEqual(seen.heard.length, 1)
		}),
	)
})
