import { DatabaseSync } from "node:sqlite"
import { makeBoard } from "@kira/board/Board"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { CHECKS_PROGRAM, readToMachine } from "@kira/wire/Machine"
import { assert, describe, it } from "@effect/vitest"
import { Duration, Effect } from "effect"
import { TestClock } from "effect/testing"
import { SAY_WAIT } from "../src/Machine.ts"
import type { SayAsked } from "../src/Machine.ts"
import { makeMachineWaiting } from "../src/MachineWaiting.ts"
import { makeRelay } from "../src/Relay.ts"
import type { SayAnswer } from "../src/Relay.ts"

// What the model of specs/WaitingDelivery.tla found in the code before it was mended, each the
// shortest way there.

const ADA = "ada@example.com"
const SESSION = `code_${"a".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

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

	it("is not taken as sent by a late answer to what was asked before the relay was made again", () => {
		const sent: Array<string | Uint8Array> = []
		const lines = {
			machine: () => ({
				send: (message: string | Uint8Array) => void sent.push(message),
				close: () => {},
				pinged: null,
				can: [CHECKS_PROGRAM],
				saidCan: () => {},
			}),
			pages: () => [],
		}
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
