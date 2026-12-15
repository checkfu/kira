import { makeBoard } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/DoorSchemas"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { DatabaseSync } from "node:sqlite"
import { makeCheckfu } from "../src/Checkfu.ts"
import { receiptsIn } from "../src/RunReceipts.ts"

// What an agent step changed is known to be its run's from the session's own record: each act
// answers a bot on the agent service with a receipt, the lines of history it wrote, and a run that
// is over is given the lines of every receipt its sessions were answered.

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`
const OUTSIDE = `agent_${"c".repeat(32)}`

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

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(OUTSIDE, "Rex", person(ADA, 2))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 3),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_max", vault: "vlt_max", keyDigest: "d1" }, 4)
	board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 5), "a1")
	const saved = board.automations.saveDraft(
		"a1",
		0,
		{
			trigger: { kind: "manual" },
			start: "look",
			steps: { look: { kind: "agent", prompt: "Look.", next: null } },
			bot: MAX,
			budget: 100,
		},
		person(ADA, 6),
		"d1",
	)
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 7), "on")
	const admitted = board.automations.runNow("a1", person(ADA, 8), "r1")
	const run = admitted.outcome === "admitted" ? admitted.run : assert.fail("not admitted")
	const door = makeDoor(board)
	let made = 0
	const call = (bot: string): DoorCall => {
		made += 1
		const seed = made
		return {
			actor: board.bots.admit(ADA, bot, "mcp", 10 + seed),
			link: (path) => path,
			newId: (type) => `${type}_${seed}`,
		}
	}
	const file = (title: string, bot = MAX, key?: string) =>
		door.act(
			{ command: "IssueFile", input: { title }, ...(key === undefined ? {} : { key }) },
			call(bot),
		)
	const runsOf = (number: number) =>
		board
			.activity("issue", board.issues.byNumber(number)?.id ?? "")
			.map((line) => line.run?.id ?? null)
	return { board, door, call, file, run, runsOf }
}

const textOf = (text: string) => [{ type: "text", text }]
const called = (id: string, name: string, server = "kira") => ({
	id,
	seq: 1,
	type: "agent.mcp_tool_use",
	name,
	mcp_server_name: server,
	input: {},
})
const answered = (id: string, content: unknown) => ({
	id: `${id}_result`,
	seq: 2,
	type: "agent.mcp_tool_result",
	mcp_tool_use_id: id,
	content,
})

/** The agent service, holding one session's calls and their answers. */
const holding = (
	calls: ReadonlyArray<ReturnType<typeof called>>,
	results: ReadonlyArray<ReturnType<typeof answered>>,
) =>
	makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request, url) =>
				Effect.sync(() => {
					const asked = url.searchParams.get("types[]")
					const known = url.pathname === "/v1/sessions/s1/events"
					return HttpClientResponse.fromWeb(
						request,
						new Response(
							JSON.stringify({
								data: asked === "agent.mcp_tool_use" ? calls : results,
								next_page: null,
							}),
							{ status: known ? 200 : 404 },
						),
					)
				}),
			),
		),
	)

describe("what an agent step changed", () => {
	it.effect("is its run's, by the receipts its session was answered, and nothing else is", () =>
		Effect.gen(function* () {
			const { board, door, call, file, run, runsOf } = setUp()
			const one = file("In the run")
			const elsewhere = file("The same bot, in a chat")
			const many = door.actMany(
				{ commands: [{ command: "IssueFile", input: { title: "Many" } }] },
				call(MAX),
			)
			const quoted = file(`A title with "receipt":"1-999" in it`)
			const checkfu = yield* holding(
				[
					called("u1", "act"),
					called("u2", "act_many"),
					called("u3", "get"),
					called("u4", "act", "elsewhere"),
					called("u5", "act"),
				],
				[
					answered("u1", textOf(JSON.stringify(one))),
					answered("u2", textOf(JSON.stringify(many))),
					// another tool's words, or another server's, are no receipt
					answered("u3", textOf(JSON.stringify(elsewhere))),
					answered("u4", textOf(JSON.stringify(elsewhere))),
					answered("u5", textOf(JSON.stringify({ ...quoted, receipt: undefined }))),
				],
			)
			const receipts = yield* receiptsIn(checkfu, ["s1"])
			assert.strictEqual(receipts.length, 2)
			board.automations.claimed(run, receipts)
			assert.deepStrictEqual([...new Set(runsOf(1))], [run])
			assert.deepStrictEqual([...new Set(runsOf(2))], [null])
			assert.deepStrictEqual([...new Set(runsOf(3))], [run])
			assert.deepStrictEqual([...new Set(runsOf(4))], [null])
			// a person's own line inside a range stays theirs
			board.issues.file({ id: "mine", title: "Mine" }, person(ADA, 40), "mine")
			board.automations.claimed(run, [{ from: 1, to: 9999 }])
			assert.deepStrictEqual([...new Set(runsOf(5))], [null])
		}),
	)

	it.effect("has no receipt from outside, in an act step, or for a key that ran before", () =>
		Effect.sync(() => {
			const { door, call, file, run } = setUp()
			const acting = { ...call(MAX), inRun: run }
			const step = door.act({ command: "IssueFile", input: { title: "A step" } }, acting)
			assert.isUndefined(step.receipt)
			assert.isUndefined(file("From outside", OUTSIDE).receipt)
			assert.isDefined(file("Once", MAX, "k").receipt)
			assert.isUndefined(file("Once", MAX, "k").receipt)
		}),
	)

	it.effect("is left unsaid when the session is gone from the agent service", () =>
		Effect.gen(function* () {
			const checkfu = yield* holding([], [])
			assert.deepStrictEqual(yield* receiptsIn(checkfu, ["gone"]), [])
		}),
	)
})
