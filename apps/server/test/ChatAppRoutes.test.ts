import { WRONG_SIGNING } from "@kira/board/SecretRefs"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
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
import { makeCheckfu } from "../src/Checkfu.ts"
import { makeChatAppRoutes } from "../src/ChatAppRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A member links their own private conversation in the team's chat app to a bot: a channel of their
// own on the agent service, under their own vault, the app's token in that vault and nowhere in kira.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const PATH = `/api/bots/${MAX}/chat-app`
const TOKEN = "xoxb-9f3a71-token-never-shown"
const SIGNING = "sign-5c11-secret-never-shown"
const link = {
	app: "chatapp",
	application: "A0APP",
	team: "T0TEAM",
	sender: "U0BEN",
	token: TOKEN,
	signing: SIGNING,
}

const setUp = () =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_ada", keyDigest: "d1" }, 3)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
		board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(BEN, 5))
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "d_ben" })
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		let failChannel = false
		/** a service that takes a channel's senders and keeps nothing of them */
		let hearsAll = false
		/** no message has come in by the channel yet */
		let quiet = false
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
					if (request.method === "GET" && path === "/v1/environments") {
						return answer(200, {
							data: [
								{
									id: "env_bots",
									name: "kira-bots",
									archived_at: null,
									config: { browser: { type: "cloud" } },
								},
							],
							next_page: null,
						})
					}
					if (request.method === "GET" && path === "/v1/catalog_entries") {
						return answer(200, {
							data: [
								{
									id: "chatapp",
									name: "Chat App",
									domain: "chat.example.com",
									kinds: ["channel"],
									categories: [],
								},
							],
							next_page: null,
						})
					}
					if (request.method === "GET" && path.startsWith("/v1/catalog_entries/")) {
						const id = path.split("/").at(-1)
						return id === "chatapp"
							? answer(200, {
									id,
									name: "Chat App",
									domain: "chat.example.com",
									kinds: ["channel"],
									categories: [],
									api: {
										credentials: [
											{ id: "user_token", label: "User token", checkable: true },
											{ id: "bot_token", label: "Bot token", checkable: true },
										],
									},
									channel: {
										inputs: ["application_id", "signing_secret"],
										credential: "bot_token",
									},
								})
							: id === "otherchat"
								? answer(200, {
										id,
										name: "Other Chat",
										domain: null,
										kinds: ["channel"],
										categories: [],
										api: {
											credentials: [{ id: "bot_token", label: "Bot token", checkable: true }],
										},
										channel: { inputs: [], credential: "bot_token" },
									})
								: answer(200, {
										id,
										name: "A Server",
										domain: null,
										kinds: ["mcp"],
										categories: [],
									})
					}
					if (
						request.method === "POST" &&
						/^\/v1\/vaults\/[a-z_]+\/catalog_credentials$/u.test(path)
					) {
						return answer(201, { id: `cred_${sent.length}` })
					}
					if (request.method === "POST" && path === "/v1/inbound_channels") {
						return failChannel
							? // a service that repeats what it was sent
								answer(400, { error: { message: `bad signing secret ${SIGNING}` } })
							: answer(201, {
									...(hearsAll ? {} : { senders: JSON.parse(body).senders }),
									id: `inc_${String(sent.length).padStart(24, "0")}`,
									path: `/v1/incoming/inc_${String(sent.length).padStart(24, "0")}`,
								})
					}
					if (request.method === "GET" && path.endsWith("/conversations")) {
						return answer(200, {
							data: quiet
								? []
								: [
										{
											kind: "direct",
											session_id: "sess_1",
											last_activity_at: "2026-12-15T09:00:00.000Z",
										},
									],
							next_page: null,
						})
					}
					if (request.method === "GET" && path.startsWith("/v1/inbound_channels/")) {
						return answer(200, {
							id: path.split("/").at(-1),
							credential: { vault_id: "vlt_ben", credential_id: "cred_kept" },
							setup: { steps: ["Enter this address as the Request URL: https://host.test/in"] },
						})
					}
					if (request.method === "DELETE" && path.startsWith("/v1/inbound_channels/")) {
						return answer(200, { id: path.split("/").at(-1), type: "inbound_channel_deleted" })
					}
					if (request.method === "POST" && path.endsWith("/archive")) {
						return answer(200, {})
					}
					return answer(404, { error: { message: "no" } })
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(makeChatAppRoutes(board, checkfu))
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
				(found) =>
					Option.match(found, {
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
		return {
			board,
			sent,
			call,
			everything,
			failing: (on: boolean) => void (failChannel = on),
			hearingAll: () => void (hearsAll = true),
			quieting: () => void (quiet = true),
		}
	})

describe("a member's chat app linked to a bot", () => {
	it.effect(
		"binds their own private conversation under their own vault, never the bot's person's",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				assert.deepStrictEqual(JSON.parse((yield* call(BEN, "GET")).said), {
					link: null,
					conversations: [],
					steps: [],
					groups: false,
				})
				const made = yield* call(BEN, "POST", link)
				assert.strictEqual(made.status, 201)
				// the channel is bound with Ben's vault: the token in it, the same vault on the agent
				const [bound] = sent.filter((each) => each.line === "POST /v1/inbound_channels")
				const body = JSON.parse(bound?.body ?? "{}")
				assert.deepStrictEqual(
					[body.agent_id, body.vault_ids, body.credential.vault_id, body.type],
					["agent_host_1", ["vlt_ben"], "vlt_ben", "chatapp"],
				)
				// it hears Ben alone, by their own ID: a channel told of nobody would hear the whole team
				assert.deepStrictEqual(body.senders, { type: "listed", ids: ["U0BEN"] })
				assert.isFalse("space" in body)
				// its token is kept by the service as the catalogue's own credential for that app
				const token = sent.find(
					(each) => each.line === "POST /v1/vaults/vlt_ben/catalog_credentials",
				)
				const kept = JSON.parse(token?.body ?? "{}")
				assert.deepStrictEqual([kept.service, kept.credential], ["chatapp", "bot_token"])
				// nothing went to the owner's vault
				assert.isUndefined(sent.find((each) => each.line.includes("vlt_ada")))
				assert.strictEqual(board.chatChannels.of(MAX, BEN)?.sender, "U0BEN")
				// what came in by the app is read from the service: when, never what
				const seen = JSON.parse((yield* call(BEN, "GET")).said)
				assert.deepStrictEqual(seen.conversations, [{ at: "2026-12-15T09:00:00.000Z" }])
				// theirs alone: Ada has none of Ben's
				assert.isUndefined(board.chatChannels.of(MAX, ADA))
				assert.deepStrictEqual(JSON.parse((yield* call(ADA, "GET")).said), {
					link: null,
					conversations: [],
					steps: [],
					groups: false,
				})
			}),
	)

	it.effect("says that a link rests while its bot is paused, and nothing of it otherwise", () =>
		Effect.gen(function* () {
			const { board, call } = yield* setUp()
			yield* call(BEN, "POST", link)
			assert.notProperty(JSON.parse((yield* call(BEN, "GET")).said), "rests")
			board.bots.set(MAX, "paused", true, person(ADA, 20))
			const pausing = JSON.parse((yield* call(BEN, "GET")).said)
			assert.deepStrictEqual([pausing.rests, pausing.untold], ["paused", true])
			const channel = board.chatChannels.of(MAX, BEN)?.id ?? ""
			board.chatChannels.told(channel, true)
			const paused = JSON.parse((yield* call(BEN, "GET")).said)
			assert.deepStrictEqual([paused.rests, paused.untold], ["paused", undefined])
		}),
	)

	it.effect("keeps the app's token and signing secret nowhere in kira, and says neither back", () =>
		Effect.gen(function* () {
			const { call, everything } = yield* setUp()
			const made = yield* call(BEN, "POST", link)
			const seen = yield* call(BEN, "GET")
			for (const said of [made.said, seen.said, everything()]) {
				assert.notInclude(said, TOKEN)
				assert.notInclude(said, SIGNING)
			}
		}),
	)

	it.effect(
		"leaves nothing when the service refuses, and does not repeat what it said of the secret",
		() =>
			Effect.gen(function* () {
				const { board, sent, call, failing, everything } = yield* setUp()
				failing(true)
				const refused = yield* call(BEN, "POST", link)
				assert.strictEqual(refused.status, 502)
				assert.notInclude(refused.said, SIGNING)
				assert.isUndefined(board.chatChannels.of(MAX, BEN))
				// the token it made room for is taken away again
				assert.isTrue(sent.some((each) => each.line.endsWith("/archive")))
				assert.notInclude(everything(), SIGNING)
			}),
	)

	it.effect(
		"is one link a bot for a member, taken away to link another, and revoked on the service",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				yield* call(BEN, "POST", link)
				assert.strictEqual((yield* call(BEN, "POST", { ...link, sender: "U0OTHER" })).status, 409)
				const gone = yield* call(BEN, "DELETE")
				assert.deepStrictEqual(JSON.parse(gone.said), {
					link: null,
					conversations: [],
					steps: [],
					groups: false,
				})
				assert.isTrue(sent.some((each) => each.line.startsWith("DELETE /v1/inbound_channels/inc_")))
				// the app's token goes with it
				assert.isTrue(
					sent.some(
						(each) => each.line === "POST /v1/vaults/vlt_ben/credentials/cred_kept/archive",
					),
				)
				assert.isUndefined(board.chatChannels.of(MAX, BEN))
				assert.strictEqual((yield* call(BEN, "POST", { ...link, sender: "U0OTHER" })).status, 201)
			}),
	)

	it.effect(
		"lets go of the channel it made when the board then refuses the link, so none is left that nothing of kira's names",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				// a link made while this press was on its way, which it does not see: as when pressed twice at once
				board.chatChannels.made(
					{
						id: "inc_other",
						bot: MAX,
						person: BEN,
						type: "chatapp",
						sender: "U0BEN",
						path: "/other",
						application: "A0APP",
						team: "T0TEAM",
					},
					6,
				)
				board.chatChannels.of = () => undefined
				const pressed = yield* call(BEN, "POST", link)
				assert.notStrictEqual(pressed.status, 201)
				assert.isTrue(sent.some((each) => each.line === "POST /v1/inbound_channels"))
				// the channel just made is revoked, and the token it held is let go
				assert.isTrue(sent.some((each) => each.line.startsWith("DELETE /v1/inbound_channels/inc_")))
			}),
	)

	it.effect("lets go of a channel the service doesn't say hears the member alone", () =>
		Effect.gen(function* () {
			const { board, sent, call, hearingAll } = yield* setUp()
			hearingAll()
			assert.strictEqual((yield* call(BEN, "POST", link)).status, 502)
			assert.isTrue(sent.some((each) => each.line.startsWith("DELETE /v1/inbound_channels/inc_")))
			assert.isUndefined(board.chatChannels.of(MAX, BEN))
		}),
	)

	it.effect("says what is left to do in the app until a message has come in by it", () =>
		Effect.gen(function* () {
			const { call, quieting } = yield* setUp()
			yield* call(BEN, "POST", link)
			assert.deepStrictEqual(JSON.parse((yield* call(BEN, "GET")).said).steps, [])
			quieting()
			assert.deepStrictEqual(JSON.parse((yield* call(BEN, "GET")).said).steps, [
				"Enter this address as the Request URL: https://host.test/in",
			])
		}),
	)

	it.effect(
		"offers the chat apps the service lists, and refuses one it doesn't list as a chat app",
		() =>
			Effect.gen(function* () {
				const { sent, call } = yield* setUp()
				const apps = yield* call(BEN, "GET", undefined, "/api/chat-apps")
				assert.deepStrictEqual(JSON.parse(apps.said), {
					apps: [{ id: "chatapp", name: "Chat App" }],
				})
				const refused = yield* call(BEN, "POST", { ...link, app: "aserver" })
				assert.strictEqual(refused.status, 409)
				// a chat app that is linked by other things than the form asks for
				assert.strictEqual((yield* call(BEN, "POST", { ...link, app: "otherchat" })).status, 409)
				// nothing was given to the vault, nor bound
				assert.isUndefined(sent.find((each) => each.line.includes("catalog_credentials")))
				assert.isUndefined(sent.find((each) => each.line === "POST /v1/inbound_channels"))
			}),
	)

	it.effect(
		"is for a bot a member may chat with, with a vault of their own, and a link that reads",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				assert.strictEqual((yield* call(BEN, "POST", { ...link, token: "short" })).status, 400)
				assert.strictEqual((yield* call(BEN, "POST", { ...link, sender: "a b" })).status, 400)
				// said here in its own words, with nothing sent to the service
				const short = yield* call(BEN, "POST", { ...link, signing: "fifteen-letters" })
				assert.deepStrictEqual([short.status, JSON.parse(short.said).error], [400, WRONG_SIGNING])
				assert.deepStrictEqual(sent, [])
				// not shared: Ben may not
				board.hosted.edit(MAX, { shared: false }, person(ADA, 9))
				assert.strictEqual((yield* call(BEN, "POST", link)).status, 404)
				// its person may, under the bot's own vault
				assert.strictEqual((yield* call(ADA, "POST", link)).status, 201)
			}),
	)

	it.effect("a path that is no bot of kira's is not this file's: the next routes try it", () =>
		Effect.gen(function* () {
			const { call } = yield* setUp()
			assert.strictEqual(
				(yield* call(BEN, "GET", undefined, "/api/bots/not-a-bot/chat-app")).status,
				0,
			)
			assert.strictEqual(
				(yield* call(BEN, "PUT", undefined, "/api/bots/not-a-bot/chat-app")).status,
				0,
			)
		}),
	)
})
