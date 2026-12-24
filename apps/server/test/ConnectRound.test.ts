import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { detailOf } from "../src/CatalogRoutes.ts"
import { CALLBACK_PATH, makeConnectionSignInRoutes } from "../src/ConnectionSignInRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// The whole round of connecting an app that signs in with an account, from the agent service's list to
// "connected", with a stand-in app standing where the app's own server would: the entry says how it signs
// in, the connection is made at its address, the person is sent to the app's own page and comes back with a
// code, the server trades it for tokens and gives them to the bot's vault. Whoever is looking at it, the
// page, the log, the table, and what the bot is told, none of them ever holds a token or the code.

const ADA = "ada@example.com"
const BOT = `agent_${"b".repeat(32)}`
const ORIGIN = "https://kira.example.com"
const APP = "https://mcp.standin-app.example"
const AUTH = "https://auth.standin-app.example"
const ACCESS = "access-4e1d90-never-shown"
const REFRESH = "refresh-77ab-never-shown"
const CODE = "code-31c5-from-the-app"

/** What the agent service's catalogue says of the stand-in app. */
const ENTRY = {
	id: "standin",
	name: "Stand-in app",
	domain: "standin-app.example",
	kinds: ["mcp"],
	categories: ["testing"],
	mcp: {
		url: `${APP}/mcp`,
		authentication: [
			{ kind: "oauth" as const, label: "Sign in", permissions: "Read and write its notes" },
		],
	},
}

const Said = Schema.Struct({ url: Schema.String })
const sayingOf = Schema.decodeSync(Schema.fromJsonString(Said))

describe("the connect link's whole round", () => {
	it.effect(
		"goes from the list to connected, and no token or code is in a page, a log, a table or what the bot is told",
		() =>
			Effect.gen(function* () {
				const logged: Array<string> = []
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.hosted.make(
					{ id: BOT, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 2),
					null,
				)
				board.hosted.made(BOT, { agent: "agent_host_1", vault: "vlt_max", keyDigest: "d1" }, 3)
				const kept: Array<{ readonly vault: string; readonly access: string }> = []
				const asked: Array<string> = []
				const web = HttpClient.make((request) =>
					Effect.sync(() => {
						const url = new URL(request.url)
						asked.push(`${request.method} ${url.origin}${url.pathname}`)
						const said = (status: number, body: unknown) =>
							HttpClientResponse.fromWeb(request, new Response(JSON.stringify(body), { status }))
						if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
							return said(200, { authorization_servers: [AUTH] })
						}
						if (url.pathname.startsWith("/.well-known/oauth-authorization-server")) {
							return said(200, {
								authorization_endpoint: `${AUTH}/authorize`,
								token_endpoint: `${AUTH}/token`,
								registration_endpoint: `${AUTH}/register`,
							})
						}
						if (url.pathname === "/register") {
							return said(201, { client_id: "client_kira_1" })
						}
						if (url.pathname === "/token") {
							return said(200, {
								access_token: ACCESS,
								refresh_token: REFRESH,
								expires_in: 3600,
								token_type: "Bearer",
							})
						}
						return said(404, {})
					}),
				)
				const checkfu = {
					addOAuthCredential: (
						vault: string,
						_grant: { readonly clientId: string },
						tokens: { readonly access: Redacted.Redacted },
					) =>
						Effect.sync(() => {
							kept.push({ vault, access: Redacted.value(tokens.access) })
							return "vcrd_1"
						}),
					credentials: () => Effect.succeed([]),
					removeKey: () => Effect.void,
				}
				const routes = builtOf(makeConnectionSignInRoutes(board, checkfu, web))
				const call = (method: string, path: string, body?: unknown) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${path}`, {
								method,
								headers: { [ACTOR_HEADER]: ADA, origin: ORIGIN },
								...(body === undefined ? {} : { body: JSON.stringify(body) }),
							}),
						),
						(found) =>
							Option.match(found, {
								onNone: () => Effect.succeed({ status: 0, said: "", location: "" }),
								onSome: (response) =>
									Effect.promise(async () => ({
										status: response.status,
										said: await HttpServerResponse.toWeb(response).text(),
										location: HttpServerResponse.toWeb(response).headers.get("location") ?? "",
									})),
							}),
					)

				// 1. the list says the app signs in with an account, and where its server is
				const entry = detailOf({ ...ENTRY, api: undefined })
				assert.strictEqual(entry?.how, "sign_in")
				assert.strictEqual(entry?.url, `${APP}/mcp`)

				// 2. the connection is made at that address, for the bot
				board.connections.start(
					{ id: "c1", owner: BOT, server: entry?.url ?? "" },
					person(ADA, 4),
					"k-c1",
				)

				yield* Effect.gen(function* () {
					// 3. Connect: the answer is the app's own page, with a proof of what kira asked
					const begun = yield* call("POST", "/api/connections/c1/sign-in", {
						returnTo: "/bots/tools",
					})
					assert.strictEqual(begun.status, 200)
					const link = new URL(sayingOf(begun.said).url)
					assert.strictEqual(`${link.origin}${link.pathname}`, `${AUTH}/authorize`)
					const state = link.searchParams.get("state") ?? ""
					assert.strictEqual(
						(yield* call("GET", "/api/connections/c1/sign-in")).said.includes("waiting"),
						true,
					)

					// 4. the person allows it at the app's page, which sends them back with a code, once
					const back = yield* call("GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
					assert.deepStrictEqual([back.status, back.location], [302, "/bots/tools"])

					// 5. it reads as connected, and the bot's vault, nothing else, holds the token
					const standing = yield* call("GET", "/api/connections/c1/sign-in")
					assert.include(standing.said, "connected")
					assert.deepStrictEqual(kept, [{ vault: "vlt_max", access: ACCESS }])
					assert.isTrue(asked.some((line) => line === `POST ${AUTH}/token`))

					// 6. what anyone is shown or told holds none of it
					const bot = JSON.stringify([board.connections.list(BOT), board.hosted.get(BOT)])
					const table = JSON.stringify(
						rows(
							sql,
							Schema.Struct({ name: Schema.String }),
							"SELECT name FROM sqlite_master WHERE type = 'table'",
						).map(({ name }) => [
							name,
							rows(sql, Schema.Record(Schema.String, Schema.Unknown), `SELECT * FROM "${name}"`),
						]),
					)
					// what is looked through is not empty: the attempt is in the table, the connection in what the bot is told
					assert.include(table, "connection_signins")
					assert.include(bot, "c1")
					const seen = [
						begun.said,
						begun.location,
						back.said,
						back.location,
						standing.said,
						bot,
						table,
						logged.join("\n"),
					]
					for (const place of seen) {
						for (const secret of [ACCESS, REFRESH, CODE]) {
							assert.notInclude(place, secret)
						}
					}
				}).pipe(
					Effect.provide(
						Logger.layer([
							Logger.make(({ message }) => {
								logged.push(JSON.stringify(message))
							}),
						]),
					),
				)
			}),
	)
})
