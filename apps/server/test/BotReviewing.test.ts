import { makeBoard } from "@kira/board/Board"
import { serverNameOf } from "@kira/board/Connections"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { noteOf } from "@kira/board/SentWith"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { reviewingOf, verdictIn } from "../src/BotReviewing.ts"
import { ASK_INPUT_SHOWN, CheckfuError } from "../src/Checkfu.ts"
import type { HostAsk } from "../src/Checkfu.ts"
import { COUNTED_AFTER } from "../src/NameTending.ts"

// A held call of a bot whose calls are reviewed: only the reviewer's plain yes lets it run, and
// anything else leaves it waiting for the person. The agent service is a stand-in.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 11, 24, 8)
const YES = '{"run": true, "why": "You asked to post it."}'

const said = (text: string, kira: CodeEvent["kira"] = null): CodeEvent => ({
	id: `e_${text}`,
	seq: 1,
	type: "user.message",
	text,
	at: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	kira,
})

/** Ada's chat with Max, held on a call to post, and a reviewer that answers with `answer`. */
const setUp = (
	answer: string | null | CheckfuError,
	how: { readonly input?: string; readonly words?: ReadonlyArray<CodeEvent> } = {},
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Look after the notes." },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.connections.start(
		{ id: "c1", owner: MAX, server: "https://chat.example.com/mcp", bringsOutside: false },
		person(ADA, 4),
		"start",
	)
	board.connections.checked(
		"c1",
		{ attempt: 1, ok: true, tools: [{ name: "post", description: "Posts.", readOnly: false }] },
		5,
	)
	const found = board.connections.get("c1")
	assert.isDefined(found)
	board.connections.confirm("c1", found.foundDigest ?? "", ["post"], person(ADA, 6), "confirm")
	board.hosted.edit(MAX, { mode: "reviewed" }, person(ADA, 7))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Post the notes" }, person(ADA, T0))
	board.hosted.attach(CHAT, "run_1", T0)
	board.hosted.stood(CHAT, "waiting", T0 + 1)
	const held: Array<HostAsk> = [
		{
			id: "call_1",
			tool: "post",
			server: serverNameOf(found),
			input: how.input ?? '{"text":"Notes"}',
		},
	]
	const asked: Array<string> = []
	const confirmed: Array<readonly [string, boolean]> = []
	const behind: Array<Effect.Effect<void>> = []
	const { look, clocks } = reviewingOf(
		board,
		{
			asks: () => Effect.sync(() => [...held]),
			confirm: (_run, ask, allow) =>
				Effect.sync(() => {
					confirmed.push([ask, allow])
					held.splice(0)
					return "asked" as const
				}),
			wordsSaid: () => Effect.succeed(how.words ?? [said("Post the notes")]),
			askOnce: ({ text }) => {
				asked.push(text)
				return answer instanceof CheckfuError
					? Effect.fail(answer)
					: Effect.succeed({ session: "one", said: answer })
			},
			costOfOne: () => Effect.succeed({ micros: 12, unpriced: 0 }),
		},
		(work) => Effect.sync(() => void behind.push(work)),
		Effect.void,
	)
	const [clock] = clocks
	assert.isDefined(clock)
	/** What was left to run behind the ring, run to its end. */
	const land = Effect.gen(function* () {
		for (const work of behind.splice(0)) {
			const going = yield* Effect.forkChild(work)
			yield* TestClock.adjust(COUNTED_AFTER)
			yield* Fiber.join(going)
		}
	})
	const lines = () =>
		board.timeline
			.of({ kind: "asked", take: 9 }, person(ADA, T0 + 60_000))
			.did.flatMap((did) => (did._tag === "Reviewed" ? [[did.state, did.why]] : []))
	return { board, held, asked, confirmed, look, clock, land, lines }
}

describe("a held call a second model looks at first", () => {
	it.effect("runs on its yes, once, and what that cost is the conversation's", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(T0 + 2)
			const { board, asked, confirmed, clock, land, lines } = setUp(YES)
			assert.strictEqual(yield* clock.nextDue(T0 + 2), T0 + 2)
			yield* clock.tend(T0 + 2)
			// looked at: due no more until it comes to wait again
			assert.isNull(yield* clock.nextDue(T0 + 2))
			yield* land
			assert.deepStrictEqual(confirmed, [["call_1", true]])
			assert.deepStrictEqual(lines(), [["allowed", "You asked to post it."]])
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")
			assert.deepStrictEqual(board.costs.of(CHAT), { _tag: "Known", micros: 12 })
			assert.strictEqual(asked.length, 1)
			for (const part of ["Post the notes", "Look after the notes.", "post", "chat.example.com"]) {
				assert.include(asked[0], part)
			}
		}),
	)

	it.effect("waits for the person on a no, an answer that is none, and no answer", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(T0 + 2)
			for (const [answer, why] of [
				['{"run": false, "why": "It names someone you did not."}', "It names someone you did not."],
				[`Sure. ${YES}`, "The review gave no answer."],
				[null, "The review gave no answer."],
				[new CheckfuError({ status: 503, message: "down" }), "The review gave no answer."],
			] as const) {
				const { board, asked, confirmed, look, held, land, lines } = setUp(answer)
				assert.isTrue(yield* look(CHAT, "run_1", held, T0 + 2))
				yield* land
				// told of it now, and never reviewed again
				assert.isFalse(yield* look(CHAT, "run_1", held, T0 + 3))
				yield* land
				assert.deepStrictEqual(confirmed, [])
				assert.deepStrictEqual(lines(), [["referred", why]])
				assert.strictEqual(asked.length, 1)
				assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
			}
		}),
	)

	it.effect("is not sent to it where it was cut, or where the person asked for nothing", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(T0 + 2)
			for (const how of [
				{ input: "x".repeat(ASK_INPUT_SHOWN) },
				{ words: [said("Post the notes", noteOf("task", "Task: notes"))] },
			]) {
				const { asked, confirmed, look, held, land, lines } = setUp(YES, how)
				yield* look(CHAT, "run_1", held, T0 + 2)
				yield* land
				assert.deepStrictEqual([asked, confirmed], [[], []])
				assert.strictEqual(lines()[0]?.[0], "referred")
			}
		}),
	)

	it.effect("is left as it was where the person answered, or chose otherwise, meanwhile", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(T0 + 2)
			const answered = setUp(YES)
			yield* answered.look(CHAT, "run_1", [...answered.held], T0 + 2)
			answered.held.splice(0)
			yield* answered.land
			assert.deepStrictEqual(answered.confirmed, [])

			const changed = setUp(YES)
			yield* changed.look(CHAT, "run_1", changed.held, T0 + 2)
			changed.board.hosted.edit(MAX, { mode: "careful" }, person(ADA, T0 + 3))
			yield* changed.land
			assert.deepStrictEqual(changed.confirmed, [])
			assert.strictEqual(changed.lines()[0]?.[0], "referred")
		}),
	)

	it.effect("is answered by the bot's list of websites where it reads a page, in any mode", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(T0 + 2)
			const page = (id: string, url: string): HostAsk => ({
				id,
				tool: "web_fetch",
				input: JSON.stringify({ url }),
			})
			const { board, asked, held, confirmed, clock } = setUp(YES)
			board.hosted.edit(
				MAX,
				{
					mode: "free",
					sites: [
						{ host: "example.com", says: "block" },
						{ host: "bank.test", says: "ask" },
					],
				},
				person(ADA, T0),
			)
			held.splice(0, 1, page("p1", "https://example.com/a"), page("p2", "https://news.test"))
			yield* clock.tend(T0 + 2)
			assert.deepStrictEqual(confirmed, [
				["p1", false],
				["p2", true],
			])
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")

			// one to ask about is the person's, and the conversation waits for them
			board.hosted.stood(CHAT, "waiting", T0 + 3)
			held.push(page("p3", "https://bank.test"))
			yield* clock.tend(T0 + 3)
			assert.strictEqual(confirmed.length, 2)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
			assert.isNull(yield* clock.nextDue(T0 + 3))
			assert.deepStrictEqual(asked, [])
		}),
	)

	it("reads only the answer it asked for", () => {
		assert.isTrue(verdictIn(YES).run)
		assert.isTrue(verdictIn(`\`\`\`json\n${YES}\n\`\`\``).run)
		for (const other of [null, "", "yes", '{"run": "true", "why": ""}', '{"run": true}']) {
			assert.isFalse(verdictIn(other).run, String(other))
		}
	})
})
