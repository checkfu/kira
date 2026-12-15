import { DatabaseSync } from "node:sqlite"
import { makeBoard } from "@kira/board/Board"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { UNSURE_AFTER, waitingName } from "@kira/board/CodeWaiting"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { CheckfuError, failureOf } from "../src/Checkfu.ts"
import { sendNext, sendOne } from "../src/CodeWaitingSend.ts"
import { makeCodeFeedGate } from "../src/CodeFeedGate.ts"
import { telling } from "../src/Feeds.ts"

// What waits for a session's agent goes when it rests: the oldest, once, under its own name.

const ADA = "ada@example.com"
const SESSION = `code_${"a".repeat(32)}`
const RUN = "cf_1"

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

/** Ada's session with a run, two messages waiting, and a host that answers as a test says. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.code.host(
		{ id: SESSION, title: "Go", prompt: "Build it", model: "m" },
		person(ADA, 2),
		"k1",
	)
	board.code.attach(SESSION, RUN, person(ADA, 3), "k2")
	board.codeWaiting.add({ id: "w1", session: SESSION, text: "first" }, person(ADA, 4))
	board.codeWaiting.add({ id: "w2", session: SESSION, text: "second" }, person(ADA, 5))
	/** what the host was sent, with the name each came under */
	const sent: Array<string> = []
	/** how the host answers the next: nothing (it takes it), or the status it fails with */
	const answers: Array<number | "waits_on_a_yes" | "takes"> = []
	const host = {
		message: (run: string, text: string, _pictures: ReadonlyArray<unknown> = [], once?: string) =>
			Effect.suspend(() => {
				const answer = answers.shift() ?? "takes"
				sent.push(`${run}: ${text} (${once ?? "-"})`)
				return answer === "takes"
					? Effect.succeed("asked" as const)
					: Effect.fail(
							answer === "waits_on_a_yes"
								? failureOf(
										409,
										JSON.stringify({
											type: "error",
											error: {
												type: "conflict_error",
												message: "The session is awaiting an action.",
												code: "session_awaiting_action",
											},
											request_id: "req_1",
										}),
									)
								: new CheckfuError({ status: answer, message: "no" }),
						)
			}),
	}
	const texts = () => board.codeWaiting.list(SESSION, person(ADA, 99)).map((each) => each.text)
	return { board, host, sent, answers, texts }
}

describe("what waits is sent when the agent rests", () => {
	it.effect(
		"one at a time, oldest first, under a name of its own, and gone once the host took it",
		() =>
			Effect.gen(function* () {
				const { board, host, sent, texts } = setUp()
				assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 10), "sent")
				assert.deepStrictEqual(sent, [`${RUN}: first (${waitingName("w1")})`])
				assert.deepStrictEqual(texts(), ["second"])
				// the agent works on it; it rests again, and the next goes
				assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 20), "sent")
				assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 30), "none")
				assert.deepStrictEqual(sent.length, 2)
			}),
	)

	it.effect("waits again when the host says it did not take it, in the same place", () =>
		Effect.gen(function* () {
			const { board, host, sent, answers, texts } = setUp()
			// refused: it waits on a yes (409 as the host says it), or the host does not have the run
			answers.push("waits_on_a_yes")
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 10), "refused")
			assert.deepStrictEqual(texts(), ["first", "second"])
			assert.strictEqual(board.codeWaiting.next(SESSION)?.id, "w1")
			answers.push(404)
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 11), "refused")
			assert.strictEqual(board.codeWaiting.next(SESSION)?.id, "w1")
			assert.strictEqual(sent.length, 2)
		}),
	)

	it.effect(
		"stays maybe sent when it is sent again and refused: that says nothing of the first",
		() =>
			Effect.gen(function* () {
				const { board, host, answers } = setUp()
				answers.push(503, "waits_on_a_yes")
				assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 10), "unsure")
				const later = 10 + UNSURE_AFTER
				assert.strictEqual(yield* sendOne(board, host, "w1", RUN, later), "refused")
				const [first] = board.codeWaiting.list(SESSION, person(ADA, later))
				assert.deepStrictEqual([first?.state, first?.sendingAt], ["Sending", 10])
				assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, later), "none")
			}),
	)

	it.effect("never sends again by itself one whose end is not known, but its person may", () =>
		Effect.gen(function* () {
			const { board, host, sent, answers, texts } = setUp()
			// the host did not answer in time: it may have it
			answers.push(503)
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 10), "unsure")
			assert.deepStrictEqual(texts(), ["first", "second"])
			assert.deepStrictEqual(
				board.codeWaiting.list(SESSION, person(ADA, 11)).map((each) => each.state),
				["Sending", "Waiting"],
			)
			// the next rest sends nothing: it holds up the one behind it
			assert.strictEqual(yield* sendNext(board, host, SESSION, RUN, 20), "none")
			assert.strictEqual(sent.length, 1)
			// too soon to say it is not known
			assert.strictEqual(yield* sendOne(board, host, "w1", RUN, 20), "none")
			// its person sends it again: the same name, so the host takes it once whichever way it went
			assert.strictEqual(yield* sendOne(board, host, "w1", RUN, 10 + UNSURE_AFTER), "sent")
			assert.strictEqual(sent[1], `${RUN}: first (${waitingName("w1")})`)
			assert.deepStrictEqual(texts(), ["second"])
		}),
	)

	it.effect("goes as the feed says the agent rests, and only then", () =>
		Effect.gen(function* () {
			const { board, host, sent, texts } = setUp()
			const unasked = () => Effect.die("a rest asks no more than this")
			const gate = makeCodeFeedGate(board, {
				...host,
				turnCosts: () => Effect.succeed([]),
				answerPlans: unasked,
				answerQuestion: unasked,
				unanswered: unasked,
				runs: unasked,
				runDiff: unasked,
				workspaceFile: unasked,
				hasRoute: unasked,
			})
			const kept = (id: string, feed: Stream.Stream<CodeFeedItem>) => telling(gate, id, RUN, feed)
			const event = (type: string, text = "") => ({
				_tag: "Event" as const,
				event: {
					seq: 1,
					id: "e1",
					type,
					at: new Date(Date.now()).toISOString(),
					text,
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens: 0,
				},
			})
			// at work, or waiting on a yes: nothing goes
			yield* Stream.runDrain(kept(SESSION, Stream.make(event("session.status_running"))))
			yield* Stream.runDrain(
				kept(SESSION, Stream.make(event("session.status_idle", "requires_action"))),
			)
			assert.deepStrictEqual(sent, [])
			// at rest: the oldest goes
			yield* Stream.runDrain(kept(SESSION, Stream.make(event("session.status_idle"))))
			assert.deepStrictEqual(sent, [`${RUN}: first (${waitingName("w1")})`])
			assert.deepStrictEqual(texts(), ["second"])
		}),
	)
})
