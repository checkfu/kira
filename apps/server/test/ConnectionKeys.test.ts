import { makeBoard } from "@kira/board/Board"
import { backup } from "@kira/board/Backup"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import { makeConnectionKeyRoutes } from "../src/ConnectionKeyRoutes.ts"

// A key for a connection: typed on Kira's page, sent to the agent service into the bot's own vault,
// bound to the connection's address alone, and kept nowhere in Kira.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SERVER = "https://mcp.example.com/v1"
const TOKEN = "tok-4d7a1c-never-shown"
const NEXT = "tok-9e22-the-one-after"
const PATH = "/api/connections/c1/key"

/** The agent service: one vault, whose credentials it lists, adds to, replaces and archives. */
const setUp = () =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_max", keyDigest: "d1" }, 3)
		board.connections.start({ id: "c1", owner: MAX, server: SERVER }, person(ADA, 4), "k-c1")
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		const held: Array<{
			id: string
			created_at: string
			archived_at: string | null
			auth: unknown
			metadata: unknown
		}> = []
		const client = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const body =
						request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : ""
					const path = new URL(request.url).pathname
					sent.push({ line: `${request.method} ${path}`, body })
					const answer = (status: number, said: unknown) =>
						HttpClientResponse.fromWeb(request, new Response(JSON.stringify(said), { status }))
					if (request.method === "GET" && path === "/v1/vaults/vlt_max/credentials") {
						return answer(200, {
							data: held.filter((each) => each.archived_at === null),
							next_page: null,
						})
					}
					if (request.method === "POST" && path === "/v1/vaults/vlt_max/credentials") {
						const made = JSON.parse(body)
						const id = `cred_${held.length + 1}`
						held.push({
							id,
							created_at: "2026-12-15T10:00:00.000Z",
							archived_at: null,
							// the host never gives a token back
							auth: { ...made.auth, token: undefined },
							metadata: made.metadata,
						})
						return answer(200, { id })
					}
					const archive = /credentials\/(cred_\d+)\/archive$/u.exec(path)
					if (request.method === "POST" && archive !== null) {
						const found = held.find((each) => each.id === archive[1])
						if (found !== undefined) {
							found.archived_at = "2026-12-15T11:00:00.000Z"
						}
						return answer(200, {})
					}
					if (request.method === "POST" && /credentials\/cred_\d+$/u.test(path)) {
						return answer(200, {})
					}
					return answer(404, { error: { message: "no" } })
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = makeConnectionKeyRoutes(board, checkfu)
		const call = (who: string, method: string, body?: unknown) =>
			Option.match(routes(PATH, method), {
				onNone: () => Effect.succeed({ status: 0, said: "" }),
				onSome: (answer) =>
					Effect.flatMap(
						Effect.provideService(
							answer,
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(
								new Request(`http://kira${PATH}`, {
									method,
									headers: { [ACTOR_HEADER]: who },
									...(body === undefined ? {} : { body: JSON.stringify(body) }),
								}),
							),
						),
						(response) =>
							Effect.promise(async () => ({
								status: response.status,
								said: await HttpServerResponse.toWeb(response).text(),
							})),
					),
			})
		const everything = () =>
			JSON.stringify(
				rows(
					sql,
					Schema.Struct({ name: Schema.String }),
					"SELECT name FROM sqlite_master WHERE type = 'table'",
				).map(({ name }) => [
					name,
					rows(sql, Schema.Record(Schema.String, Schema.Unknown), `SELECT * FROM "${name}"`),
				]),
			)
		return { sql, board, sent, held, call, everything }
	})

describe("a connection's key", () => {
	it.effect(
		"goes to the bot's own vault for that server's address alone, and is kept nowhere in Kira",
		() =>
			Effect.gen(function* () {
				const { sql, sent, call, everything } = yield* setUp()
				const before = yield* call(ADA, "GET")
				assert.deepStrictEqual(JSON.parse(before.said), {
					address: SERVER,
					set: false,
					by: null,
					at: null,
				})
				// what a form might send beyond the value cannot name another address or another scope
				const set = yield* call(ADA, "POST", {
					value: TOKEN,
					address: "https://evil.example",
					site: "x",
				})
				assert.strictEqual(set.status, 200)
				const created = sent.find((each) => each.line === "POST /v1/vaults/vlt_max/credentials")
				const auth = JSON.parse(created?.body ?? "{}").auth
				assert.deepStrictEqual(auth.scope, { match: "exact", targets: [SERVER] })
				assert.deepStrictEqual(auth.send, {
					type: "header",
					name: "Authorization",
					value: "Bearer {token}",
				})
				assert.strictEqual(auth.token, TOKEN)
				// the page is told a key is set, where it goes, by whom and when: never the key
				assert.deepStrictEqual(JSON.parse(set.said), {
					address: SERVER,
					set: true,
					by: "Ada",
					at: "2026-12-15T10:00:00.000Z",
				})
				const held = [everything(), JSON.stringify(backup(sql)), before.said, set.said].join("\n")
				assert.notInclude(held, TOKEN)
			}),
	)

	it.effect(
		"sends a header of its own as the value alone, and replaces a key it holds without a second",
		() =>
			Effect.gen(function* () {
				const { sent, call, held } = yield* setUp()
				yield* call(ADA, "POST", { value: TOKEN, header: "X-Api-Key" })
				const auth = JSON.parse(
					sent.find((each) => each.line.endsWith("/credentials") && each.line.startsWith("POST"))
						?.body ?? "{}",
				).auth
				assert.deepStrictEqual(auth.send, { type: "header", name: "X-Api-Key", value: "{token}" })
				const again = yield* call(ADA, "POST", { value: NEXT })
				assert.strictEqual(again.status, 200)
				assert.strictEqual(held.length, 1)
				const replaced = sent.find(
					(each) => each.line === "POST /v1/vaults/vlt_max/credentials/cred_1",
				)
				assert.deepStrictEqual(JSON.parse(replaced?.body ?? "{}"), { token: NEXT })
				assert.notInclude(again.said, NEXT)
			}),
	)

	it.effect(
		"is for the bot's person alone, refuses what is not a key, and is taken away on request",
		() =>
			Effect.gen(function* () {
				const { call, held, sent } = yield* setUp()
				assert.strictEqual((yield* call(BEN, "POST", { value: TOKEN })).status, 404)
				assert.strictEqual((yield* call(BEN, "GET")).status, 404)
				assert.strictEqual((yield* call(ADA, "POST", { value: "short" })).status, 400)
				assert.strictEqual(
					(yield* call(ADA, "POST", { value: TOKEN, header: "Bad Header:" })).status,
					400,
				)
				assert.strictEqual(held.length, 0)
				yield* call(ADA, "POST", { value: TOKEN })
				const gone = yield* call(ADA, "DELETE")
				assert.deepStrictEqual(JSON.parse(gone.said), {
					address: SERVER,
					set: false,
					by: null,
					at: null,
				})
				assert.isTrue(
					sent.some((each) => each.line === "POST /v1/vaults/vlt_max/credentials/cred_1/archive"),
				)
			}),
	)
})
