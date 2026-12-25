import { makeBoard } from "@kira/board/Board"
import { backup } from "@kira/board/Backup"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import type { NewSecretAsk } from "@kira/board/SecretAsks"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError, makeCheckfu } from "../src/Checkfu.ts"
import { makeAutomationSecretRoutes, SECRETS_PATH } from "../src/AutomationSecretRoutes.ts"
import { makeBotSecretRoutes } from "../src/BotSecretRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { makeConnectionKeyRoutes, unkept } from "../src/ConnectionKeyRoutes.ts"

// A key for a connection: typed on kira's page, sent to the agent service into the bot's own vault,
// bound to the connection's address alone, and kept nowhere in kira.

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
		/** The connection's own server, which lists its tools for whoever brings the key it takes. */
		const server = { takes: "", asked: 0 }
		const web = HttpClient.make((request) =>
			Effect.sync(() => {
				server.asked += 1
				if (server.takes === "" || request.headers["authorization"] !== server.takes) {
					return HttpClientResponse.fromWeb(request, new Response("{}", { status: 401 }))
				}
				const body =
					request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "{}"
				const result = {
					tools: [
						{ name: "search", description: "Finds things.", inputSchema: { type: "object" } },
					],
				}
				return HttpClientResponse.fromWeb(
					request,
					new Response(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(body).id ?? 0, result })),
				)
			}),
		)
		const routes = builtOf(makeConnectionKeyRoutes(board, checkfu, web).calls)
		const secretRoutes = builtOf(
			makeAutomationSecretRoutes(board, checkfu, web, makeBotSecretRoutes(board, checkfu).keepFor),
		)
		/** A card's Save: the value to the ask, by its id */
		const gives = (who: string, ask: string, body: unknown) => {
			const path = `${SECRETS_PATH}/asked/${ask}`
			return Effect.flatMap(
				answeredBy(
					secretRoutes,
					new Request(`http://kira${path}`, {
						method: "POST",
						headers: { [ACTOR_HEADER]: who },
						body: JSON.stringify(body),
					}),
				),
				Option.match({
					onNone: () => Effect.succeed({ status: 0, said: "" }),
					onSome: (response) =>
						Effect.promise(async () => ({
							status: response.status,
							said: await HttpServerResponse.toWeb(response).text(),
						})),
				}),
			)
		}
		const call = (who: string, method: string, body?: unknown, path = PATH) =>
			Effect.flatMap(
				answeredBy(
					routes,
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: who },
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
					}),
				),
				Option.match({
					onNone: () => Effect.succeed({ status: 0, said: "" }),
					onSome: (response) =>
						Effect.promise(async () => ({
							status: response.status,
							said: await HttpServerResponse.toWeb(response).text(),
						})),
				}),
			)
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
		return { sql, board, sent, held, server, call, everything, gives }
	})

describe("a connection's key", () => {
	it.effect(
		"lists the server's tools with it as it is given, for its person to confirm, and is kept where it won't",
		() =>
			Effect.gen(function* () {
				const { board, held, server, call, everything } = yield* setUp()
				const found = () => board.connections.get("c1")?.found.map((tool) => tool.name)
				// one the server doesn't take is kept all the same, and the check goes on
				assert.strictEqual((yield* call(ADA, "POST", { value: NEXT })).status, 200)
				assert.strictEqual(held.length, 1)
				assert.deepStrictEqual(found(), [])
				assert.strictEqual(board.connections.get("c1")?.state, "checking")
				// the check ran out: the right key checks it again
				board.connections.expire(11 * 60_000)
				assert.strictEqual(board.connections.get("c1")?.state, "broken")
				server.takes = `Bearer ${TOKEN}`
				yield* call(ADA, "POST", { value: TOKEN })
				assert.deepStrictEqual(found(), ["search"])
				const checked = board.connections.get("c1")
				assert.strictEqual(checked?.state, "checking")
				// none is on until it is confirmed, and a working one is left as its person has it
				assert.deepStrictEqual(checked?.tools, [])
				board.connections.confirm(
					"c1",
					checked?.foundDigest ?? "",
					["search"],
					person(ADA, 9),
					"k-confirm",
				)
				const asked = server.asked
				yield* call(ADA, "POST", { value: TOKEN })
				assert.strictEqual(server.asked, asked)
				assert.strictEqual(board.connections.get("c1")?.state, "working")
				assert.notInclude(everything(), TOKEN)
			}),
	)

	it.effect(
		"of the workspace's own connection is an admin's to give and remove, a member's to see",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				board.settings.sayWorkspaceVaultId("vlt_max")
				board.connections.start(
					{ id: "c_ws", owner: "workspace", server: SERVER },
					person(ADA, 5),
					"k-ws",
				)
				const path = "/api/connections/c_ws/key"
				assert.strictEqual((yield* call(BEN, "GET", undefined, path)).status, 200)
				for (const [method, body] of [["POST", { value: TOKEN }], ["DELETE"]] as const) {
					const refused = yield* call(BEN, method, body, path)
					assert.strictEqual(refused.status, 403)
					assert.include(refused.said, "Only an admin can do that. Ask Ada.")
				}
				assert.isTrue(sent.every((each) => each.line.startsWith("GET ")))
				assert.strictEqual((yield* call(ADA, "POST", { value: TOKEN }, path)).status, 200)
			}),
	)

	it.effect("is each account's own, where two are connected at one address", () =>
		Effect.gen(function* () {
			const { board, held, call } = yield* setUp()
			board.settings.sayWorkspaceVaultId("vlt_max")
			const [work, home] = ["c_work", "c_home"].map((id, index) => {
				board.connections.start(
					{ id, owner: "workspace", server: SERVER },
					person(ADA, 5 + index),
					id,
				)
				return `/api/connections/${id}/key`
			})
			const set = (path: string | undefined) =>
				Effect.map(call(ADA, "GET", undefined, path), ({ said }) => said.includes('"set":true'))
			yield* call(ADA, "POST", { value: TOKEN }, work)
			assert.deepStrictEqual([yield* set(work), yield* set(home)], [true, false])
			yield* call(ADA, "POST", { value: NEXT }, home)
			assert.deepStrictEqual(
				held.map(({ metadata }) => metadata),
				["c_work", "c_home"].map((id) => ({
					kira_key: "connection",
					kira_connection: id,
					kira_set_by: "Ada",
				})),
			)
			// one taken away leaves the other's
			yield* call(ADA, "DELETE", undefined, work)
			assert.deepStrictEqual([yield* set(work), yield* set(home)], [false, true])
		}),
	)

	it.effect(
		"of a person's own account, connected for the workspace, is theirs to give and remove, whatever their role",
		() =>
			Effect.gen(function* () {
				const { board, call } = yield* setUp()
				board.settings.sayWorkspaceVaultId("vlt_max")
				board.people.setRole(BEN, "admin", person(ADA, 5))
				board.connections.start(
					{ id: "c_own", owner: "workspace", server: SERVER, ownAccount: BEN },
					person(BEN, 6),
					"k-own",
				)
				board.people.setRole(BEN, "member", person(ADA, 7))
				const path = "/api/connections/c_own/key"
				assert.strictEqual((yield* call(BEN, "POST", { value: TOKEN }, path)).status, 200)
				const gone = yield* call(BEN, "DELETE", undefined, path)
				assert.strictEqual(gone.status, 200)
				assert.isFalse(JSON.parse(gone.said).set)
			}),
	)

	it.effect(
		"goes to the bot's own vault for that server's address alone, and is kept nowhere in kira",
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

describe("a key a bot asked for, for one of its connections", () => {
	const ask = (board: ReturnType<typeof makeBoard>, id: string, over: Partial<NewSecretAsk> = {}) =>
		board.secretAsks.ask(
			{
				id,
				secret: { name: "MCP_KEY", site: "", header: "Authorization", before: "Bearer " },
				why: "To read your mail",
				connection: "c1",
				...over,
			},
			MAX,
			{ by: MAX, kind: "agent", for: ADA, door: "mcp", at: 10 },
		)

	it.effect(
		"goes into the bot's vault for the connection's address, and is kept nowhere in kira",
		() =>
			Effect.gen(function* () {
				const { sql, board, sent, gives, everything } = yield* setUp()
				ask(board, "ask_conn01")
				const given = yield* gives(ADA, "ask_conn01", {
					value: TOKEN,
					site: "https://evil.example",
				})
				assert.strictEqual(given.status, 200)
				const created = sent.find((each) => each.line === "POST /v1/vaults/vlt_max/credentials")
				const auth = JSON.parse(created?.body ?? "{}").auth
				assert.deepStrictEqual(auth.scope, { match: "exact", targets: [SERVER] })
				assert.strictEqual(auth.token, TOKEN)
				assert.deepStrictEqual(board.secretAsks.of(MAX, person(ADA, 20)), [])
				// it is the connection's key, not an automation's secret
				assert.deepStrictEqual(board.secrets.list(person(ADA, 21)), [])
				assert.notInclude([everything(), JSON.stringify(backup(sql)), given.said].join("\n"), TOKEN)
			}),
	)

	it.effect(
		"sends nothing when the connection is gone or moved since the card, and not for another person",
		() =>
			Effect.gen(function* () {
				const { sql, board, sent, gives } = yield* setUp()
				ask(board, "ask_conn02")
				// someone else cannot give it
				assert.strictEqual((yield* gives(BEN, "ask_conn02", { value: TOKEN })).status, 404)
				// its address changed since the card was shown
				sql.run("UPDATE connections SET server = 'https://other.example/mcp' WHERE id = 'c1'")
				const moved = yield* gives(ADA, "ask_conn02", { value: TOKEN })
				assert.strictEqual(moved.status, 403)
				assert.include(moved.said, "nothing was sent")
				sql.run("UPDATE connections SET server = ? WHERE id = 'c1'", SERVER)
				// removed since
				board.connections.disconnect("c1", person(ADA, 30), "k-gone")
				assert.strictEqual((yield* gives(ADA, "ask_conn02", { value: TOKEN })).status, 403)
				assert.isFalse(sent.some((each) => each.line.includes("/credentials")))
				assert.strictEqual(board.secretAsks.of(MAX, person(ADA, 31)).length, 1)
			}),
	)
})

describe("a secret a bot asked for as its own", () => {
	it.effect(
		"goes into the bot's vault for its host alone, and kira keeps only that there is one",
		() =>
			Effect.gen(function* () {
				const { sql, board, sent, gives, everything } = yield* setUp()
				board.secretAsks.ask(
					{
						id: "ask_own001",
						secret: {
							name: "ACME_KEY",
							site: "https://api.acme.test/v1",
							header: "X-Api-Key",
							before: "",
						},
						why: "To read your orders",
						own: true,
					},
					MAX,
					{ by: MAX, kind: "agent", for: ADA, door: "mcp", at: 10 },
				)
				assert.strictEqual((yield* gives(BEN, "ask_own001", { value: TOKEN })).status, 404)
				const given = yield* gives(ADA, "ask_own001", {
					value: TOKEN,
					site: "https://evil.example",
				})
				assert.strictEqual(given.status, 200, given.said)
				const created = sent.filter((each) => each.line === "POST /v1/vaults/vlt_max/credentials")
				assert.strictEqual(created.length, 1)
				const made = JSON.parse(created[0]?.body ?? "{}")
				assert.deepStrictEqual(made.auth, {
					type: "environment_variable",
					name: "ACME_KEY",
					allowed_hosts: ["api.acme.test"],
					send: { type: "header", name: "X-Api-Key", value: "{token}" },
					token: TOKEN,
				})
				assert.strictEqual(made.metadata.kira_key, "bot_secret")
				assert.isTrue(board.hosted.work().some((each) => each.bot.id === MAX && each.secrets))
				assert.deepStrictEqual(board.secretAsks.of(MAX, person(ADA, 20)), [])
				// not one its person's automations may use
				assert.deepStrictEqual(board.secrets.list(person(ADA, 21)), [])
				assert.notInclude([everything(), JSON.stringify(backup(sql)), given.said].join("\n"), TOKEN)
			}),
	)
})

describe("what kira says when the agent service refuses a key's call", () => {
	it("names the refusal and carries the service's own reason, short", () => {
		const refused = unkept(new CheckfuError({ status: 404, message: "The vault was not found." }))
		assert.strictEqual(refused.status, 502)
		assert.strictEqual(
			refused.message,
			"The agent service refused it. It said: The vault was not found.",
		)
		assert.include(
			unkept(new CheckfuError({ status: 400, message: "x".repeat(900) })).message,
			"x".repeat(200),
		)
		assert.notInclude(
			unkept(new CheckfuError({ status: 400, message: "x".repeat(900) })).message,
			"x".repeat(201),
		)
		assert.include(
			unkept(new CheckfuError({ status: 503, message: "down" })).message,
			"couldn't be reached, so nothing was saved",
		)
	})
})
