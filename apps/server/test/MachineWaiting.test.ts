import { makeBoard } from "@kira/board/Board"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { person } from "@kira/board/Values"
import { CHECKS_PROGRAM, readToMachine } from "@kira/wire/Machine"
import { assert, describe, it } from "@effect/vitest"
import { Duration, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { makeDeliveries } from "../../connector/src/Deliveries.ts"
import { SAY_WAIT } from "../src/Machine.ts"
import type { SayAsked } from "../src/Machine.ts"
import { makeMachineWaiting } from "../src/MachineWaiting.ts"
import { makeRelay } from "../src/Relay.ts"
import type { SayAnswer } from "../src/Relay.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// What the model of specs/WaitingDelivery.tla found in the code before it was mended, each the
// shortest way there.

const ADA = "ada@example.com"
const SESSION = `code_${"a".repeat(32)}`

const linesTo = (sent: Array<string | Uint8Array>) => ({
	machine: () => ({
		send: (message: string | Uint8Array) => void sent.push(message),
		close: () => {},
		pinged: null,
		can: [CHECKS_PROGRAM],
		saidCan: () => {},
	}),
	pages: () => [],
})

describe("a message that waits for an agent on a machine", () => {
	it.effect("stays maybe sent when an older reading of it is sent and turned away", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.code.host({ id: SESSION, title: "Go", prompt: "Go", model: "m" }, person(ADA, 2), "k")
			const read = board.codeWaiting.add(
				{ id: "w1", session: SESSION, text: "first" },
				person(ADA, 3),
			)
			const answers: Array<SayAsked> = [
				{ _tag: "Unanswered" },
				{ _tag: "Answered", outcome: "busy" },
			]
			let said = 0
			const waiting = makeMachineWaiting(
				board,
				{
					online: () => Effect.succeed(true),
					say: () =>
						Effect.sync(() => {
							said += 1
							return answers.shift() ?? { _tag: "Offline" }
						}),
				},
				(work) => work,
			)
			const state = () => board.codeWaiting.list(SESSION, person(ADA, 4))[0]?.state
			yield* waiting.send("m", read, "pressed")
			yield* TestClock.adjust(Duration.millis(UNSURE_AFTER))
			// picked while it only waited, and sent now: by itself it is not, and its person's is turned away
			assert.deepStrictEqual(yield* waiting.send("m", read, "byItself"), { _tag: "OnItsWay" })
			assert.strictEqual(said, 1)
			yield* waiting.send("m", read, "pressed")
			assert.deepStrictEqual([said, state()], [2, "Sending"])
		}),
	)

	it.effect(
		"retries a lost reply under a new ask without dispatching the same instruction twice",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.code.host({ id: SESSION, title: "Go", prompt: "Go", model: "m" }, person(ADA, 2), "k")
				const row = board.codeWaiting.add(
					{ id: "w1", session: SESSION, text: "again" },
					person(ADA, 3),
				)
				const sent: Array<string | Uint8Array> = []
				const relay = makeRelay(linesTo(sent), 7)
				const deliver = yield* makeDeliveries
				const dispatched: Array<string> = []
				const waiting = makeMachineWaiting(
					board,
					{
						online: () => Effect.succeed(true),
						say: (_, session, said) =>
							Effect.gen(function* () {
								const answers: Array<SayAnswer> = []
								const giveUp = relay.askSay(session, said, (answer) => void answers.push(answer))
								const last = sent.at(-1)
								const word = typeof last === "string" ? readToMachine(last) : undefined
								if (word?._tag !== "say" || word.id === undefined) {
									return yield* Effect.die("expected named say")
								}
								assert.strictEqual(word.id, "kira-waiting-w1")
								const outcome = yield* deliver(word.session, word.id, (attempt) =>
									Effect.gen(function* () {
										assert.isTrue(yield* attempt.dispatch)
										dispatched.push(word.text)
										yield* attempt.confirm
										return yield* attempt.answer
									}),
								)
								if (word.ask === 8) {
									assert.isTrue(word.byItself)
									yield* Effect.sleep(SAY_WAIT)
									giveUp()
									return { _tag: "Unanswered" } as const
								}
								assert.strictEqual(word.ask, 9)
								assert.isUndefined(word.byItself)
								relay.machineSaid(JSON.stringify({ _tag: "said", ask: word.ask, outcome }))
								return answers[0] ?? ({ _tag: "Unanswered" } as const)
							}),
					},
					(work) => work,
				)
				const sending = yield* Effect.forkScoped(waiting.send("m", row, "byItself"))
				yield* TestClock.adjust(SAY_WAIT)
				assert.deepStrictEqual(yield* Fiber.join(sending), { _tag: "Unanswered" })
				yield* TestClock.adjust(Duration.millis(UNSURE_AFTER - Duration.toMillis(SAY_WAIT) - 1))
				assert.deepStrictEqual(yield* waiting.send("m", row, "pressed"), { _tag: "OnItsWay" })
				yield* TestClock.adjust("1 millis")
				assert.deepStrictEqual(yield* waiting.send("m", row, "byItself"), { _tag: "OnItsWay" })
				assert.strictEqual(board.codeWaiting.list(SESSION, person(ADA, 4))[0]?.state, "Sending")
				assert.deepStrictEqual(yield* waiting.send("m", row, "pressed"), {
					_tag: "Answered",
					outcome: "sent",
				})
				assert.deepStrictEqual(dispatched, ["again"])
				assert.deepStrictEqual(board.codeWaiting.list(SESSION, person(ADA, 4)), [])
			}),
	)

	it.effect(
		"tells an agent that another agent wrote it, and says nothing of its person's own",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const bot = `agent_${"c".repeat(32)}`
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(bot, "Claude", person(ADA, 1), { trusted: true })
				board.code.host({ id: SESSION, title: "Go", prompt: "Go", model: "m" }, person(ADA, 2), "k")
				const said: Array<string> = []
				const waiting = makeMachineWaiting(
					board,
					{
						online: () => Effect.succeed(true),
						say: (_, __, { text }) =>
							Effect.sync(() => {
								said.push(text)
								return { _tag: "Answered", outcome: "sent" } as const
							}),
					},
					(work) => work,
				)
				const agent = { by: bot, kind: "agent", for: ADA, door: "mcp", at: 3 } as const
				for (const [id, actor] of [
					["w1", agent],
					["w2", person(ADA, 4)],
				] as const) {
					const row = board.codeWaiting.add({ id, session: SESSION, text: "Run the tests." }, actor)
					yield* waiting.send("m", row, "pressed")
				}
				assert.deepStrictEqual(said, [
					"[From Claude, an agent, not from your person.]\n\nRun the tests.",
					"Run the tests.",
				])
			}),
	)

	it("is not taken as sent by a late answer to what was asked before the relay was made again", () => {
		const sent: Array<string | Uint8Array> = []
		const lines = linesTo(sent)
		const ask = (relay: ReturnType<typeof makeRelay>, text: string) => {
			const heard: Array<SayAnswer> = []
			relay.askSay(SESSION, { text, mode: "rest", id: text }, (answer) => void heard.push(answer))
			const last = sent.at(-1)
			const put = typeof last === "string" ? readToMachine(last) : undefined
			return { heard, number: put?._tag === "say" ? put.ask : undefined }
		}
		const answered = (number: number | undefined) =>
			JSON.stringify({ _tag: "said", ask: number, outcome: "sent" })
		// the object slept with the line up: what it knew of its first question went with it
		const first = ask(makeRelay(lines, 7), "first")
		const relay = makeRelay(lines, 4_000_000_000)
		const second = ask(relay, "second")
		relay.machineSaid(answered(first.number))
		assert.deepStrictEqual(second.heard, [])
		relay.machineSaid(answered(second.number))
		assert.deepStrictEqual(second.heard, [{ _tag: "Answered", outcome: "sent" }])
	})

	it("is given up by its machine's line before it may be sent again (UnsureTooSoon)", () => {
		assert.isBelow(Duration.toMillis(SAY_WAIT), UNSURE_AFTER)
	})
})
