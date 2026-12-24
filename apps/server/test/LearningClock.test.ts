import { makeBoard } from "@kira/board/Board"
import { QUIET_FOR } from "@kira/board/BotLearning"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { learnedIn, learningClockOf } from "../src/LearningClock.ts"
import { COUNTED_AFTER } from "../src/NameTending.ts"

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"

describe("what bots learn", () => {
	it.effect("asks the bot's own model once, keeps what it found, and what that cost", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 2),
				"https://d",
			)
			board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
			board.botNotes.save(MAX, "tea.md", "Ada likes tea.", "", person(ADA, 4))
			board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 5))
			board.hosted.attach(CHAT, "run_1", 6)
			board.botLearning.set(MAX, true, person(ADA, 7))
			board.hosted.stood(CHAT, "idle", 100)
			for (const due of board.said.due(9)) {
				board.said.keep(due, [
					{
						id: "e1",
						seq: 1,
						type: "user.message",
						text: "Jo runs invoicing",
						at: "1970-01-01T00:00:00.100Z",
						tool: null,
						toolId: null,
						kind: null,
						isError: false,
						tokens: 0,
					},
				])
			}
			const asked: Array<readonly [string, string]> = []
			const clock = learningClockOf(
				board,
				{
					askAs: (agent, { text }) => {
						asked.push([agent, text])
						return Effect.succeed({
							session: "one",
							said: '```json\n{"notes": [{"path": "people/jo.md", "text": "Jo runs invoicing."}]}\n```',
						})
					},
					costOfOne: () => Effect.succeed({ micros: 12, unpriced: 0 }),
				},
				(work) => work,
				Effect.void,
			)
			assert.strictEqual(yield* clock.nextDue(200), 100 + QUIET_FOR)
			const ringing = yield* Effect.forkChild(clock.tend(100 + QUIET_FOR))
			yield* TestClock.adjust(COUNTED_AFTER)
			yield* Fiber.join(ringing)
			assert.strictEqual(asked.length, 1)
			assert.strictEqual(asked[0]?.[0], "agent_1")
			assert.include(asked[0]?.[1] ?? "", "tea.md: Ada likes tea.")
			assert.include(asked[0]?.[1] ?? "", "Person: Jo runs invoicing")
			assert.strictEqual(board.botNotes.get(MAX, ADA, "people/jo.md")?.text, "Jo runs invoicing.")
			assert.deepStrictEqual(board.botLearning.get(MAX, person(ADA, 1)).month, {
				_tag: "Known",
				micros: 12,
			})
			assert.isNull(yield* clock.nextDue(100 + QUIET_FOR))
		}),
	)

	it("takes nothing from an answer that is not what was asked for", () => {
		assert.deepStrictEqual(learnedIn(null), [])
		assert.deepStrictEqual(learnedIn("Nothing to keep."), [])
		assert.deepStrictEqual(learnedIn('{"notes": "none"}'), [])
		assert.lengthOf(
			learnedIn(
				JSON.stringify({ notes: Array.from({ length: 9 }, () => ({ path: "a.md", text: "x" })) }),
			),
			5,
		)
	})
})
