import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Logger from "effect/Logger"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { DatabaseSync } from "node:sqlite"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"

const ADA = "ada@example.com"
const AGENT = `agent_${"c".repeat(32)}`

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

describe("the door's tools", () => {
	it("an external agent gets these eight and no way out: no open, call, ask or finish", () => {
		assert.deepStrictEqual(Object.keys(DoorTools.tools).toSorted(), [
			"act",
			"act_many",
			"activity",
			"approvals",
			"describe",
			"get",
			"search",
			"whoami",
		])
	})

	it.effect(
		"a read the database can't answer is Unavailable, worded as any refusal, and logged by name",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				sql.run("DROP TABLE issue_words")
				const logged: Array<unknown> = []
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const results = yield* tools.handle("search", { text: "login" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
					Effect.provide(
						Logger.layer([Logger.make(({ message, fiber }) => logged.push([message, fiber]))]),
					),
				)
				const last = [...results].at(-1)
				assert.isTrue(last?.isFailure)
				assert.deepStrictEqual(last?.result, {
					refused: "Unavailable",
					reason: "This couldn't be read just now. Try again in a moment.",
				})
				assert.isTrue(JSON.stringify(logged).includes("search could not be read"))
			}),
	)

	it.effect(
		"an answer says when messages name the agent, until it has read them; whoami counts them",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.channels.create({ id: "c1", title: "general" }, person(ADA, 3), "c1")
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const request = HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				)
				/** A tool's last answer, as the JSON an agent is sent. */
				const said = <E, R>(
					handled: Effect.Effect<Stream.Stream<{ readonly result: unknown }, E>, E, R>,
				) =>
					handled.pipe(
						Effect.flatMap(Stream.runCollect),
						Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
						Effect.provideService(HttpServerRequest.HttpServerRequest, request),
					)
				const sentence = '"waiting":"1 message names you and is unread: get with mentions: true."'
				assert.notInclude(yield* said(tools.handle("approvals", {})), '"waiting"')
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: `@${AGENT} hello` },
					person(ADA, 4),
					"k1",
				)
				assert.include(yield* said(tools.handle("approvals", {})), sentence)
				assert.include(yield* said(tools.handle("search", {})), sentence)
				assert.include(yield* said(tools.handle("whoami", {})), '"mentions":1')
				// reading them is the answer that no longer says so
				const read = yield* said(tools.handle("get", { mentions: true }))
				assert.include(read, '"id":"m1"')
				assert.notInclude(read, '"waiting"')
				assert.include(yield* said(tools.handle("whoami", {})), '"mentions":0')
			}),
	)

	it.effect(
		"get reads a hosted session's turn and latest reply from the host, at most once in ten seconds",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.code.host(
					{ id: "code_s", title: "Fix it", project: null, prompt: "Fix it" },
					person(ADA, 3),
					"h",
					null,
				)
				board.code.attach("code_s", "run_s", person(ADA, 4), "a")
				let reads = 0
				const host = {
					latest: (run: string) =>
						Effect.sync(() => {
							reads += 1
							return { turn: "ready" as const, said: `${run} is done (${reads})`, asks: false }
						}),
				}
				const tools = yield* DoorTools.pipe(
					Effect.provide(doorHandlers(board, PLAIN_HEADERS, true, host)),
				)
				const request = HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				)
				const read = tools.handle("get", { code: "code_s" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(HttpServerRequest.HttpServerRequest, request),
				)
				const first = yield* read
				assert.include(first, '"turn":"ready"')
				assert.include(first, '"said":"run_s is done (1)"')
				assert.include(first, '"outside":true')
				// what the host said is kept as how it stands, so rows say it too
				assert.deepStrictEqual(board.code.get("code_s")?.life, {
					_tag: "Hosted",
					run: "run_s",
					ended: false,
					standing: "idle",
				})
				// within ten seconds: the same reading, the host not asked again
				yield* TestClock.adjust("5 seconds")
				assert.include(yield* read, "(1)")
				yield* TestClock.adjust("6 seconds")
				assert.include(yield* read, "(2)")
				assert.strictEqual(reads, 2)
			}),
	)
})
