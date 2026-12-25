import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { SIGN_IN_WAITS, SIGN_IN_WORDS } from "@kira/board/ConnectionSignIns"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import {
	CALLBACK_PATH,
	makeConnectionSignInRoutes,
	publicHttps,
} from "../src/ConnectionSignInRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A person signs in to an app with an account, at the app's own page, for a connection of theirs: the
// app's server says how, kira registers itself, and what comes back is tokens that go to the bot's own vault
// and nowhere else. A refused or abandoned sign-in says so in words. A stand-in app stands in for the real
// one: what only the owner's own account can prove is whether a real app's server answers this way.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SERVER = "https://mcp.example.com/mcp"
const ORIGIN = "https://kira.example.com"
const ACCESS = "access-9f3a71-never-shown"
const REFRESH = "refresh-5c11-never-shown"
const CODE = "code-2b7e-from-the-app"
const AUTHORIZE = "https://auth.example.com/authorize"
const TOKEN = "https://auth.example.com/token"

interface Stand {
	/** its server answers with a document that never ends */
	endless?: boolean
	/** how many bytes of it were read */
	sent?: number
	/** the app has no registration endpoint */
	closed: boolean
	/** its token endpoint refuses */
	refuses: boolean
}

const setUp = (server = SERVER) =>
	Effect.sync(() => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_max", keyDigest: "d1" }, 3)
		board.connections.start({ id: "c1", owner: MAX, server }, person(ADA, 4), "k-c1")
		const stand: Stand = { closed: false, refuses: false }
		const asked: Array<{ readonly line: string; readonly body: string }> = []
		const kept: Array<{
			readonly vault: string
			readonly server: string
			readonly access: string
			readonly refresh: string | undefined
			readonly clientId: string
		}> = []
		const web = HttpClient.make((request) =>
			Effect.sync(() => {
				const body =
					request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : ""
				const url = new URL(request.url)
				asked.push({ line: `${request.method} ${url.origin}${url.pathname}`, body })
				const answer = (status: number, said: unknown) =>
					HttpClientResponse.fromWeb(request, new Response(JSON.stringify(said), { status }))
				if (stand.endless === true) {
					return HttpClientResponse.fromWeb(
						request,
						new Response(
							new ReadableStream({
								pull: (sink) => {
									stand.sent = (stand.sent ?? 0) + 16 * 1024
									sink.enqueue(new Uint8Array(16 * 1024).fill(32))
								},
							}),
						),
					)
				}
				if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
					return answer(200, { authorization_servers: ["https://auth.example.com"] })
				}
				if (url.pathname.startsWith("/.well-known/oauth-authorization-server")) {
					return answer(200, {
						authorization_endpoint: AUTHORIZE,
						token_endpoint: TOKEN,
						...(stand.closed ? {} : { registration_endpoint: "https://auth.example.com/register" }),
					})
				}
				if (url.pathname === "/register") {
					return answer(201, { client_id: "client_kira_1" })
				}
				if (url.pathname === "/token") {
					return stand.refuses
						? answer(400, { error: `invalid_grant ${ACCESS}` })
						: answer(200, {
								access_token: ACCESS,
								refresh_token: REFRESH,
								expires_in: 3600,
								token_type: "Bearer",
							})
				}
				if (`${url.origin}${url.pathname}` === SERVER) {
					return request.headers["authorization"] === `Bearer ${ACCESS}`
						? answer(200, {
								jsonrpc: "2.0",
								id: JSON.parse(body).id ?? 0,
								result: { tools: [{ name: "search", description: "Finds things." }] },
							})
						: answer(401, {})
				}
				return answer(404, {})
			}),
		)
		/** the credentials the vault holds */
		const held: Array<{
			readonly id: string
			readonly auth: { readonly type: string; readonly mcp_server_url: string }
			readonly metadata: Readonly<Record<string, string>>
		}> = []
		const checkfu = {
			addOAuthCredential: (
				vault: string,
				grant: {
					readonly connection: { readonly id: string; readonly server: string }
					readonly clientId: string
				},
				tokens: {
					readonly access: Redacted.Redacted
					readonly refresh: Redacted.Redacted | undefined
				},
			) =>
				Effect.sync(() => {
					kept.push({
						vault,
						server: grant.connection.server,
						access: Redacted.value(tokens.access),
						refresh: tokens.refresh === undefined ? undefined : Redacted.value(tokens.refresh),
						clientId: grant.clientId,
					})
					const id = `vcrd_${kept.length}`
					held.push({
						id,
						auth: { type: "mcp_oauth", mcp_server_url: grant.connection.server },
						metadata: { kira_connection: grant.connection.id },
					})
					return id
				}),
			credentials: () => Effect.sync(() => [...held]),
		}
		const routes = builtOf(makeConnectionSignInRoutes(board, checkfu, web))
		const call = (who: string, method: string, path: string, body?: unknown, again = routes) =>
			Effect.flatMap(
				answeredBy(
					again,
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: who, origin: ORIGIN },
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
					}),
				),
				(found) =>
					Option.match(found, {
						onNone: () =>
							Effect.succeed({ status: 0, said: "", location: null as string | null, type: "" }),
						onSome: (response) =>
							Effect.promise(async () => ({
								status: response.status,
								said: await HttpServerResponse.toWeb(response).text(),
								location: HttpServerResponse.toWeb(response).headers.get("location"),
								type: HttpServerResponse.toWeb(response).headers.get("content-type") ?? "",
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
		/** Presses Connect, as the app's page would be gone to: the state it gave. */
		const begin = (who = ADA) =>
			Effect.gen(function* () {
				const made = yield* call(who, "POST", "/api/connections/c1/sign-in", {
					returnTo: "/bots/x",
				})
				const url = made.status === 200 ? new URL(JSON.parse(made.said).url) : undefined
				return { made, url, state: url?.searchParams.get("state") ?? "" }
			})
		return { board, sql, stand, asked, kept, held, routes, call, everything, begin, web, checkfu }
	})

describe("signing in to an app with an account", () => {
	it.effect("goes to the app's own page, registered and proved for the person who pressed", () =>
		Effect.gen(function* () {
			const { board, asked, begin, everything } = yield* setUp()
			const { made, url, state } = yield* begin()
			assert.strictEqual(made.status, 200)
			assert.strictEqual(`${url?.origin ?? ""}${url?.pathname ?? ""}`, AUTHORIZE)
			assert.strictEqual(url?.searchParams.get("client_id"), "client_kira_1")
			assert.strictEqual(url?.searchParams.get("redirect_uri"), `${ORIGIN}${CALLBACK_PATH}`)
			assert.strictEqual(url?.searchParams.get("code_challenge_method"), "S256")
			assert.strictEqual(url?.searchParams.get("resource"), SERVER)
			// registered itself at the app, as a public client, and kept nothing secret
			const registered = asked.find(
				(each) => each.line === "POST https://auth.example.com/register",
			)
			assert.strictEqual(JSON.parse(registered?.body ?? "{}").token_endpoint_auth_method, "none")
			assert.strictEqual(board.signIns.get(state)?.state, "waiting")
			assert.notInclude(everything(), url?.searchParams.get("code_challenge") ?? "?")
		}),
	)

	it.effect(
		"to the workspace's own connection takes an admin, but to a person's own account that person, whatever their role",
		() =>
			Effect.gen(function* () {
				const { board, call } = yield* setUp()
				board.settings.sayWorkspaceVaultId("vlt_workspace")
				board.people.setRole(BEN, "admin", person(ADA, 5))
				for (const [id, own] of [
					["c_ws", {}],
					["c_own", { ownAccount: BEN }],
				] as const) {
					board.connections.start(
						{ id, owner: "workspace", server: SERVER, ...own },
						person(BEN, 6),
						`k-${id}`,
					)
				}
				board.people.setRole(BEN, "member", person(ADA, 7))
				const signIn = (id: string) =>
					call(BEN, "POST", `/api/connections/${id}/sign-in`, { returnTo: "/bots/x" })
				const refused = yield* signIn("c_ws")
				assert.strictEqual(refused.status, 403)
				assert.include(refused.said, "Only an admin can do that. Ask Ada.")
				assert.strictEqual((yield* signIn("c_own")).status, 200)
			}),
	)

	it.effect("is not used up by a HEAD, which is none of its own: a link checker's look", () =>
		Effect.gen(function* () {
			const { board, kept, call, begin } = yield* setUp()
			const { state } = yield* begin()
			const looked = yield* call(ADA, "HEAD", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
			assert.strictEqual(looked.status, 0)
			assert.strictEqual(board.signIns.standing("c1", ADA, 0), "waiting")
			assert.strictEqual(kept.length, 0)
			const back = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
			assert.strictEqual(back.status, 302)
		}),
	)

	it.effect(
		"trades what comes back for tokens that go to the bot's own vault, and to no page, table or log",
		() =>
			Effect.gen(function* () {
				const { board, asked, kept, call, begin, everything } = yield* setUp()
				const { state } = yield* begin()
				const back = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
				// brought back to where they were, with nothing in the address
				assert.deepStrictEqual([back.status, back.location], [302, "/bots/x"])
				assert.deepStrictEqual(
					kept.map((each) => [each.vault, each.server, each.access, each.refresh, each.clientId]),
					[["vlt_max", SERVER, ACCESS, REFRESH, "client_kira_1"]],
				)
				// the proof sent matches the challenge asked, and the code is used once
				const traded = asked.find((each) => each.line === "POST https://auth.example.com/token")
				assert.include(traded?.body ?? "", `code=${CODE}`)
				assert.strictEqual(board.signIns.standing("c1", ADA, 0), "connected")
				// its tools are listed as it is signed in to, for the person to confirm: none is on
				assert.deepStrictEqual(
					board.connections.get("c1")?.found.map((tool) => tool.name),
					["search"],
				)
				assert.deepStrictEqual(board.connections.get("c1")?.tools, [])
				for (const said of [back.said, back.location ?? "", everything()]) {
					for (const secret of [ACCESS, REFRESH, CODE]) {
						assert.notInclude(said, secret)
					}
				}
				const again = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
				assert.strictEqual(again.status, 400)
				assert.strictEqual(kept.length, 1)
			}),
	)

	it.effect(
		"signed in again, lets go of the sign-in before, and leaves another account's there",
		() =>
			Effect.gen(function* () {
				const { board, held, call, begin } = yield* setUp()
				held.push({
					id: "vcrd_other",
					auth: { type: "mcp_oauth", mcp_server_url: SERVER },
					metadata: { kira_connection: "c_other" },
				})
				for (const _ of [1, 2]) {
					const { state } = yield* begin()
					yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
				}
				assert.deepStrictEqual(board.hostKeys.gone(5), [{ vault: "vlt_max", credential: "vcrd_1" }])
			}),
	)

	it.effect("keeps nothing for a connection disconnected while its person was at the app", () =>
		Effect.gen(function* () {
			const { board, kept, call, begin } = yield* setUp()
			const { state } = yield* begin()
			board.connections.disconnect("c1", person(ADA, 9), "gone")
			yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
			assert.deepStrictEqual(kept, [])
			assert.strictEqual((yield* begin()).made.status, 409)
		}),
	)

	it.effect(
		"says in words when the person refused, the app refused, or it was never finished",
		() =>
			Effect.gen(function* () {
				const { board, stand, kept, call, begin } = yield* setUp()
				// the person did not allow it at the app's page
				const first = yield* begin()
				const denied = yield* call(
					ADA,
					"GET",
					`${CALLBACK_PATH}?error=access_denied&state=${first.state}`,
				)
				assert.strictEqual(denied.location, "/bots/x")
				const said = JSON.parse((yield* call(ADA, "GET", "/api/connections/c1/sign-in")).said)
				assert.deepStrictEqual(said, {
					standing: "refused",
					words: "You didn't allow it at the app's page. Nothing was connected.",
				})
				// the app's token endpoint refuses what kira brings
				stand.refuses = true
				const second = yield* begin()
				yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${second.state}`)
				const refused = JSON.parse((yield* call(ADA, "GET", "/api/connections/c1/sign-in")).said)
				assert.strictEqual(refused.standing, "refused")
				assert.notInclude(refused.words, ACCESS)
				// one that is never answered reads as not finished, once its time has gone
				stand.refuses = false
				yield* begin()
				yield* TestClock.adjust(SIGN_IN_WAITS + 1000)
				const abandoned = JSON.parse((yield* call(ADA, "GET", "/api/connections/c1/sign-in")).said)
				assert.deepStrictEqual(abandoned, {
					standing: "abandoned",
					words: SIGN_IN_WORDS.abandoned,
				})
				assert.deepStrictEqual(kept, [])
				assert.isDefined(board.signIns.latest("c1", ADA))
			}),
	)

	it.effect(
		"is finished by a server that remembers nothing of the press: the object sleeps while they are at the app",
		() =>
			Effect.gen(function* () {
				const { board, kept, call, begin, web, checkfu } = yield* setUp()
				const { state } = yield* begin()
				// the workspace's object was put to sleep and woken: what it held in memory is gone
				const woken = builtOf(makeConnectionSignInRoutes(board, checkfu, web))
				const back = yield* call(
					ADA,
					"GET",
					`${CALLBACK_PATH}?code=${CODE}&state=${state}`,
					undefined,
					woken,
				)
				assert.deepStrictEqual([back.status, back.location], [302, "/bots/x"])
				assert.strictEqual(board.signIns.standing("c1", ADA, 0), "connected")
				assert.strictEqual(kept.length, 1)
			}),
	)

	it.effect("a second callback while the first is finishing leaves the attempt as it is", () =>
		Effect.gen(function* () {
			const { board, call, begin } = yield* setUp()
			const { state } = yield* begin()
			// the first callback has taken the proof and is trading the code
			assert.isDefined(board.signIns.take(state))
			const twin = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
			assert.strictEqual(twin.status, 400)
			assert.strictEqual(board.signIns.standing("c1", ADA, 0), "waiting")
		}),
	)

	it.effect(
		"is the person's own: another's callback, a state not given, and one that came back late are refused in words",
		() =>
			Effect.gen(function* () {
				const { board, sql, asked, kept, routes, call, begin } = yield* setUp()
				const { state } = yield* begin()
				// a teammate has no connection of Ada's, and cannot finish her sign-in
				assert.strictEqual(
					(yield* call(BEN, "POST", "/api/connections/c1/sign-in", { returnTo: "/x" })).status,
					404,
				)
				const another = yield* call(BEN, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
				assert.strictEqual(another.status, 400)
				const unknown = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=nope`)
				assert.strictEqual(unknown.status, 400)
				// a person lands here from the app's page: it is a page that says so, with the way back, never raw JSON
				for (const refused of [another, unknown]) {
					assert.include(refused.type, "text/html")
					assert.include(refused.said, "That sign-in isn't waiting any more.")
					assert.include(refused.said, 'href="/bots/connections"')
					assert.include(refused.said, "Connections")
					assert.notInclude(refused.said, '{"error"')
				}
				// it came back after the app's page was waited for: the same state brings no tokens
				yield* TestClock.adjust("11 minutes")
				const lost = yield* call(ADA, "GET", `${CALLBACK_PATH}?code=${CODE}&state=${state}`)
				assert.strictEqual(lost.location, "/bots/x")
				assert.strictEqual(board.signIns.standing("c1", ADA, 0), "refused")
				assert.strictEqual(
					rows(
						sql,
						Schema.Struct({ why: Schema.NullOr(Schema.String) }),
						"SELECT why FROM connection_signins",
					)[0]?.why,
					"The sign-in took too long to come back, so nothing was connected. Try again.",
				)
				assert.deepStrictEqual(kept, [])
				assert.isFalse(asked.some((each) => each.line.endsWith("/token")))
				assert.isDefined(routes)
			}),
	)

	it.effect("stops reading an app's answer that is larger than any it needs", () =>
		Effect.gen(function* () {
			const app = yield* setUp()
			app.stand.endless = true
			assert.strictEqual((yield* app.begin()).made.status, 409)
			// four documents are asked for at most, each up to 64 KB and the piece that passed it
			assert.isAtMost(app.stand.sent ?? 0, 4 * (64 + 3 * 16) * 1024)
		}),
	)

	it.effect(
		"is refused in words for an app that gives kira no way in, or one that is not on the internet",
		() =>
			Effect.gen(function* () {
				const closed = yield* setUp()
				closed.stand.closed = true
				const refused = yield* closed.begin()
				assert.strictEqual(refused.made.status, 409)
				assert.include(refused.made.said, "doesn't let kira start an account sign-in")
				assert.isUndefined(closed.board.signIns.latest("c1", ADA))
				// a machine's own address is never asked
				const own = yield* setUp("https://localhost/mcp")
				assert.strictEqual((yield* own.begin()).made.status, 409)
				assert.deepStrictEqual(own.asked, [])
				for (const address of [
					"http://mcp.example.com",
					"https://10.0.0.5/x",
					"https://[::1]/x",
					"https://a:b@x.example.com",
					// a bare address and a network's own names are never an app on the web
					"https://203.0.113.7/mcp",
					"https://tools.lan/mcp",
					"https://tools/mcp",
				]) {
					assert.isUndefined(publicHttps(address))
				}
				assert.isDefined(publicHttps("https://mcp.example.com/mcp"))
				assert.isDefined(publicHttps("https://mcp.example.com:8443/mcp"))
			}),
	)
})
