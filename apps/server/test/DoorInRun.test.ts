import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Stream from "effect/Stream"
import { DatabaseSync } from "node:sqlite"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"

// A bot step's session calls the door with its bot's one key, which says nothing of the run. The
// step is told its run, and names it beside what it does: taken only for a run of its own, going.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const HELPER = `agent_${"d".repeat(32)}`
const BYSTANDER = `agent_${"e".repeat(32)}`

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

describe("a bot naming the run it works in", () => {
	it.effect("has what it changes said to be that run's, and a run not its own refused", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.bots.connect(BOT, "Rex", person(ADA, 2))
			board.bots.connect(HELPER, "Max", person(ADA, 2))
			board.bots.connect(BYSTANDER, "Eve", person(ADA, 2))
			board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
			const saved = board.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "look",
					steps: {
						look: { kind: "agent", prompt: "Look.", next: "help" },
						help: { kind: "agent", prompt: "Help.", bot: HELPER, next: null },
					},
					bot: BOT,
					budget: 100,
				},
				person(ADA, 4),
				"d1",
			)
			board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
			const admitted = board.automations.runNow("a1", person(ADA, 6), "r1")
			const run = admitted.outcome === "admitted" ? admitted.run : ""
			board.automations.started(run, "checkfu_run", 7)
			const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
			const from = (bot: string) =>
				HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: bot },
					}),
				)
			const request = from(BOT)
			const filed = (title: string, named?: string, bot = BOT) =>
				tools
					.handle("act", {
						command: "IssueFile",
						input: { title },
						...(named === undefined ? {} : { run: named }),
					})
					.pipe(
						Effect.flatMap(Stream.runCollect),
						Effect.map((results) => [...results].at(-1)),
						Effect.provideService(HttpServerRequest.HttpServerRequest, from(bot)),
					)
			const runsOf = (number: number) =>
				board
					.activity("issue", board.issues.byNumber(number)?.id ?? "")
					.map((line) => line.run?.id ?? null)

			assert.isFalse((yield* filed("In the run", run))?.isFailure)
			assert.include(runsOf(1), run)
			assert.notInclude(runsOf(1), null)

			assert.isFalse((yield* filed("On its own"))?.isFailure)
			assert.notInclude(runsOf(2), run)

			assert.isTrue((yield* filed("In another", "a1.99"))?.isFailure)
			assert.strictEqual(board.issues.byNumber(3), undefined)

			yield* tools
				.handle("act_many", { commands: [{ command: "IssueFile", input: { title: "Many" } }], run })
				.pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(HttpServerRequest.HttpServerRequest, request),
				)
			assert.include(runsOf(3), run)

			// a bot one of its steps is done by works in it too; another bot of the same person does not
			assert.isFalse((yield* filed("By the helper", run, HELPER))?.isFailure)
			assert.include(runsOf(4), run)
			assert.isTrue((yield* filed("By a bystander", run, BYSTANDER))?.isFailure)
		}),
	)
})
