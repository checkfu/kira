import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as ServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { DatabaseSync } from "node:sqlite"
import { doorMcp } from "../src/DoorTools.ts"
import { withOlderRevisions } from "../src/McpRevisions.ts"

// The door answers apps on MCP 2025-11-25 and 2025-06-18 as well as 2026-07-28, and none of them
// with a session: an older app's initialize, ping and calls, and a 2026 app's calls as before.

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

interface Answered {
	readonly status: number
	readonly session: string | null
	readonly body: string
}

/** A door on a board in memory, and a way to post a message to it as an app would. */
const door = Effect.gen(function* () {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	const served = yield* HttpRouter.toHttpEffect(doorMcp(board, PLAIN_HEADERS))
	const send = (method: string, message: Schema.Json, headers: Record<string, string> = {}) =>
		Effect.gen(function* () {
			const request = ServerRequest.fromWeb(
				new Request("http://kira/mcp", {
					method,
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						[PLAIN_HEADERS.actor]: ADA,
						[PLAIN_HEADERS.bot]: AGENT,
						...headers,
					},
					body:
						method === "GET"
							? null
							: typeof message === "string"
								? message
								: JSON.stringify(message),
				}),
			)
			const response = yield* withOlderRevisions(Effect.scoped(served)).pipe(
				Effect.provideService(HttpServerRequest, request),
			)
			const web = HttpServerResponse.toWeb(response)
			return {
				status: web.status,
				session: web.headers.get("mcp-session-id"),
				body: yield* Effect.promise(() => web.text()),
			} satisfies Answered
		})
	return {
		post: (message: Schema.Json, headers?: Record<string, string>) =>
			send("POST", message, headers),
		get: send("GET", {}),
	}
})

const OLD = { "mcp-protocol-version": "2025-06-18" }

/** JSON-RPC's codes for a body that isn't JSON, and for more than one request. */
const NOT_JSON = -32_700
const NOT_ONE_REQUEST = -32_600

describe("the door's older revisions", () => {
	it.effect("answers the revision asked for, or the newest older one", () =>
		Effect.gen(function* () {
			const { post } = yield* door
			for (const [asked, answered] of [
				["2025-06-18", "2025-06-18"],
				["2025-11-25", "2025-11-25"],
				["2024-01-01", "2025-11-25"],
			] as const) {
				const opened = yield* post({
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: {
						protocolVersion: asked,
						capabilities: {},
						clientInfo: { name: "app", version: "1" },
					},
				})
				assert.strictEqual(opened.status, 200, opened.body)
				assert.strictEqual(JSON.parse(opened.body).result.protocolVersion, answered)
			}
		}),
	)

	it.effect("an older app initializes, lists the tools and calls one, with no session", () =>
		Effect.gen(function* () {
			const { post } = yield* door
			const opened = yield* post({
				jsonrpc: "2.0",
				id: 1,
				method: "initialize",
				params: {
					protocolVersion: "2025-06-18",
					capabilities: {},
					clientInfo: { name: "app", version: "1" },
				},
			})
			assert.strictEqual(opened.status, 200, opened.body)
			assert.isNull(opened.session)
			const init = JSON.parse(opened.body)
			assert.strictEqual(init.result.protocolVersion, "2025-06-18")
			assert.deepStrictEqual(init.result.serverInfo, { name: "kira", version: "0.1.0" })
			assert.deepStrictEqual(init.result.capabilities.tools, { listChanged: false })
			assert.include(init.result.instructions, "issue tracker")
			// the notification after it, and a ping
			assert.strictEqual(
				(yield* post({ jsonrpc: "2.0", method: "notifications/initialized" }, OLD)).status,
				202,
			)
			assert.deepStrictEqual(
				JSON.parse((yield* post({ jsonrpc: "2.0", id: 2, method: "ping" }, OLD)).body),
				{
					jsonrpc: "2.0",
					id: 2,
					result: {},
				},
			)
			const listed = yield* post({ jsonrpc: "2.0", id: 3, method: "tools/list" }, OLD)
			const tools = JSON.parse(listed.body)
			assert.strictEqual(tools.id, 3)
			assert.include(listed.body, '"name":"whoami"')
			// the 2026-only fields are taken off
			assert.isUndefined(tools.result.resultType)
			assert.isUndefined(tools.result.ttlMs)
			const called = JSON.parse(
				(yield* post(
					{
						jsonrpc: "2.0",
						id: 4,
						method: "tools/call",
						params: { name: "whoami", arguments: {} },
					},
					OLD,
				)).body,
			)
			assert.strictEqual(called.id, 4)
			assert.include(called.result.content[0].text, ADA)
			assert.isNull(listed.session)
		}),
	)

	it.effect("is told only what is served, with tools any client's checks take", () =>
		Effect.gen(function* () {
			const { post } = yield* door
			const opened = JSON.parse(
				(yield* post({
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: {
						protocolVersion: "2025-11-25",
						capabilities: {},
						clientInfo: { name: "app", version: "1" },
					},
				})).body,
			)
			// logging/setLevel is gone from 2026 and never answered, so logging is not offered
			assert.isUndefined(opened.result.capabilities.logging)
			assert.isUndefined(opened.result.capabilities.completions)
			const listed = JSON.parse(
				(yield* post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, OLD)).body,
			)
			const tools: ReadonlyArray<{
				name: string
				description: string
				annotations: { readOnlyHint: boolean; idempotentHint: boolean }
				outputSchema?: { type?: string }
			}> = listed.result.tools
			const get = tools.find((tool) => tool.name === "get")
			assert.strictEqual(get?.annotations.readOnlyHint, false)
			assert.strictEqual(get?.annotations.idempotentHint, false)
			assert.include(get?.description ?? "", "mentions: true")
			assert.include(get?.description ?? "", "marks them read")
			const search = tools.find((tool) => tool.name === "search")
			assert.strictEqual(search?.annotations.readOnlyHint, true)
			assert.strictEqual(search?.annotations.idempotentHint, true)
			// an output schema has an object root, or there is none
			assert.deepStrictEqual(
				tools.flatMap((tool) =>
					tool.outputSchema !== undefined && tool.outputSchema.type !== "object" ? [tool.name] : [],
				),
				[],
			)
			assert.strictEqual(
				tools.find((tool) => tool.name === "act_many")?.outputSchema?.type,
				"object",
			)
			const many = JSON.parse(
				(yield* post(
					{
						jsonrpc: "2.0",
						id: 3,
						method: "tools/call",
						params: {
							name: "act_many",
							arguments: {
								commands: [{ command: "IssueFile", input: { title: "Login fails" }, key: "m1" }],
							},
						},
					},
					OLD,
				)).body,
			)
			// the lines as text, as before, and in structured content as the schema says
			const lines = JSON.parse(many.result.content[0].text)
			assert.strictEqual(lines[0].index, 0)
			assert.deepStrictEqual(many.result.structuredContent, { lines })
		}),
	)

	it.effect(
		"a read given a field it doesn't take is refused, naming it, and never answers as if it matched",
		() =>
			Effect.gen(function* () {
				const { post } = yield* door
				const called = JSON.parse(
					(yield* post(
						{
							jsonrpc: "2.0",
							id: 4,
							method: "tools/call",
							params: { name: "search", arguments: { query: "zzzz nothing" } },
						},
						OLD,
					)).body,
				)
				assert.isTrue(called.result.isError)
				assert.strictEqual(
					called.result.content[0].text,
					`Invalid parameters for tool 'search': Expected no excess property\n  at ["query"]`,
				)
			}),
	)

	it.effect("a refusal by the door itself, such as of an origin, is answered as it said it", () =>
		Effect.gen(function* () {
			const { post } = yield* door
			const opened = yield* post(
				{
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: {
						protocolVersion: "2025-11-25",
						capabilities: {},
						clientInfo: { name: "app", version: "1" },
					},
				},
				{ origin: "https://elsewhere.example" },
			)
			assert.strictEqual(opened.status, 403, opened.body)
			assert.include(JSON.parse(opened.body).error.message, "is not allowed")
		}),
	)

	it.effect(
		"an app on 2025-11-25 that sends no version header after initialize is answered too",
		() =>
			Effect.gen(function* () {
				const { post } = yield* door
				const called = JSON.parse(
					(yield* post({
						jsonrpc: "2.0",
						id: "a",
						method: "tools/call",
						params: { name: "whoami", arguments: {} },
					})).body,
				)
				assert.strictEqual(called.id, "a")
				assert.include(JSON.stringify(called), AGENT)
			}),
	)

	it.effect("a 2026 app is answered by the door as before, and GET is still refused", () =>
		Effect.gen(function* () {
			const { post, get } = yield* door
			const meta = {
				"io.modelcontextprotocol/protocolVersion": "2026-07-28",
				"io.modelcontextprotocol/clientCapabilities": {},
			}
			const listed = yield* post(
				{ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta } },
				{ "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" },
			)
			assert.strictEqual(listed.status, 200)
			assert.strictEqual(JSON.parse(listed.body).result.resultType, "complete")
			assert.strictEqual((yield* get).status, 405)
		}),
	)

	it.effect("refuses what isn't one JSON-RPC request", () =>
		Effect.gen(function* () {
			const { post } = yield* door
			assert.strictEqual(JSON.parse((yield* post("not json", OLD)).body).error.code, NOT_JSON)
			assert.strictEqual(
				JSON.parse((yield* post([{ jsonrpc: "2.0", id: 1, method: "ping" }], OLD)).body).error.code,
				NOT_ONE_REQUEST,
			)
		}),
	)
})
