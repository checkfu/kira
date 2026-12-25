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
import { makeChatAppAdoption } from "../src/ChatAppAdoption.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import { makeProjectChatAppRoutes } from "../src/ProjectChatAppRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A member links their own private conversation in the team's chat app to a project: a channel of
// their own, bound to the project's code agent and its repository, under their own vault. A session the
// channel starts is theirs, taken up because the channel is kira's own; any other is ended.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const PATH = "/api/projects/p/chat-app"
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
		board.projects.create(
			{ id: "p", title: "Launch", description: "Ship it." },
			person(ADA, 2),
			"k1",
		)
		board.projects.edit("p", "repo", null, "https://github.com/acme/api", person(ADA, 3), "k2")
		board.projects.edit("p", "vaults", null, "vault_gh", person(ADA, 3), "k3")
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		/** the sessions the service made for a channel, and what it says of each */
		const sessions = new Map<
			string,
			{ agent: string; metadata: Record<string, string>; title: string | null }
		>()
		const conversations = new Map<string, Array<string>>()
		let failChannel = false
		let failList = false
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
					if (request.method === "GET" && path === "/v1/models") {
						return answer(200, { data: [{ id: "anthropic/m1" }], next_page: null })
					}
					if (request.method === "GET" && path === "/v1/environments") {
						return answer(200, {
							data: [
								{
									id: "env_code",
									name: "kira-code",
									archived_at: null,
									config: { browser: { type: "cloud" } },
								},
							],
							next_page: null,
						})
					}
					if (request.method === "GET" && path === "/v1/vaults") {
						return answer(200, { data: [], next_page: null })
					}
					if (request.method === "GET" && path === "/v1/agents") {
						return answer(200, {
							data: [
								{
									id: "agent_code",
									name: "Kira Code (anthropic)",
									archived_at: null,
									metadata: {
										kira: "code",
										kira_harness: "pi",
										kira_provider: "anthropic",
										kira_plan: "2",
									},
								},
							],
							next_page: null,
						})
					}
					if (request.method === "GET" && path.startsWith("/v1/catalog_entries/")) {
						return answer(200, {
							id: "chatapp",
							name: "Chat App",
							domain: "chat.example.com",
							kinds: ["channel"],
							categories: [],
							api: { credentials: [{ id: "bot_token", label: "Bot token", checkable: true }] },
						})
					}
					if (request.method === "POST" && path === "/v1/vaults") {
						return answer(200, { id: "vlt_member" })
					}
					if (request.method === "POST" && path.endsWith("/catalog_credentials")) {
						return answer(201, { id: "cred_token" })
					}
					if (request.method === "POST" && path === "/v1/inbound_channels") {
						return failChannel
							? answer(400, { error: { message: `bad signing secret ${SIGNING}` } })
							: answer(201, {
									senders: JSON.parse(body).senders,
									id: `inc_${"1".repeat(24)}`,
									path: `/v1/incoming/inc_${"1".repeat(24)}`,
								})
					}
					if (request.method === "GET" && path.endsWith("/conversations")) {
						if (failList) {
							return answer(403, { error: { message: "refused" } })
						}
						const channel = path.split("/").at(-2) ?? ""
						return answer(200, {
							data: (conversations.get(channel) ?? []).map((session) => ({
								kind: "direct",
								session_id: session,
								last_activity_at: "2026-12-15T09:00:00.000Z",
							})),
							next_page: null,
						})
					}
					if (request.method === "GET" && path.startsWith("/v1/inbound_channels/")) {
						return answer(200, { id: path.split("/").at(-1) })
					}
					const owner = /^\/v1\/sessions\/([^/]+)$/u.exec(path)?.[1]
					if (request.method === "GET" && owner !== undefined) {
						const found = sessions.get(owner)
						return found === undefined
							? answer(404, { error: { message: "no" } })
							: answer(200, {
									id: owner,
									agent: { id: found.agent },
									metadata: found.metadata,
									title: found.title,
								})
					}
					if (request.method === "POST" && path.endsWith("/archive")) {
						return answer(200, {})
					}
					if (request.method === "DELETE" && path.startsWith("/v1/inbound_channels/")) {
						return answer(200, {})
					}
					return answer(404, { error: { message: "no" } })
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(makeProjectChatAppRoutes(board, checkfu))
		const adopt = makeChatAppAdoption(board, checkfu)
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
			sql,
			board,
			sent,
			sessions,
			conversations,
			call,
			adopt,
			everything,
			failing: (on: boolean) => void (failChannel = on),
			listFailing: (on: boolean) => void (failList = on),
		}
	})

describe("a member's chat app linked to a project", () => {
	it.effect("binds the project's agent, repository and vaults, and the member's own vault", () =>
		Effect.gen(function* () {
			const { board, sent, call } = yield* setUp()
			const made = yield* call(BEN, "POST", link)
			assert.strictEqual(made.status, 201)
			const [bound] = sent.filter((each) => each.line === "POST /v1/inbound_channels")
			const body = JSON.parse(bound?.body ?? "{}")
			assert.strictEqual(body.agent_id, "agent_code")
			assert.strictEqual(body.environment_id, "env_code")
			assert.deepStrictEqual(body.resources, [
				{ type: "github_repository", url: "https://github.com/acme/api" },
			])
			// the member's own vault first, then the project's: never the owner's or anyone else's
			assert.deepStrictEqual(body.vault_ids, ["vlt_member", "vault_gh"])
			assert.strictEqual(body.credential.vault_id, "vlt_member")
			// it hears Ben alone, by their own ID
			assert.deepStrictEqual(body.senders, { type: "listed", ids: ["U0BEN"] })
			assert.isFalse("space" in body)
			assert.strictEqual(board.projectChat.of("p", BEN)?.sender, "U0BEN")
			assert.isUndefined(board.projectChat.of("p", ADA))
		}),
	)

	it.effect(
		"keeps neither secret anywhere in kira, and leaves nothing when the service refuses",
		() =>
			Effect.gen(function* () {
				const { board, call, everything, failing, sent } = yield* setUp()
				failing(true)
				const refused = yield* call(BEN, "POST", link)
				assert.strictEqual(refused.status, 502)
				assert.notInclude(refused.said, SIGNING)
				assert.isUndefined(board.projectChat.of("p", BEN))
				assert.isTrue(sent.some((each) => each.line.endsWith("/archive")))
				failing(false)
				const made = yield* call(BEN, "POST", link)
				for (const said of [made.said, (yield* call(BEN, "GET")).said, everything()]) {
					assert.notInclude(said, TOKEN)
					assert.notInclude(said, SIGNING)
				}
			}),
	)

	it.effect("says what is wrong with a signing secret itself, and sends the service nothing", () =>
		Effect.gen(function* () {
			const { sent, call } = yield* setUp()
			const short = yield* call(BEN, "POST", { ...link, signing: "fifteen-letters" })
			assert.deepStrictEqual([short.status, JSON.parse(short.said).error], [400, WRONG_SIGNING])
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect(
		"is one link a project for a member, and is revoked on the service when taken away",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				yield* call(BEN, "POST", link)
				assert.strictEqual((yield* call(BEN, "POST", { ...link, sender: "U0OTHER" })).status, 409)
				const gone = yield* call(BEN, "DELETE")
				assert.isNull(JSON.parse(gone.said).link)
				assert.isTrue(sent.some((each) => each.line.startsWith("DELETE /v1/inbound_channels/inc_")))
				assert.isUndefined(board.projectChat.of("p", BEN))
			}),
	)

	it.effect(
		"lets go of the channel it made when the board then refuses the link, so none is left that nothing of kira's names",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = yield* setUp()
				// a link made while this press was on its way, which it does not see: as when pressed twice at once
				board.projectChat.made(
					{
						id: "inc_other",
						project: "p",
						person: BEN,
						type: "chatapp",
						sender: "U0BEN",
						path: "/other",
						agent: "agent_other",
						application: "A0APP",
						team: "T0TEAM",
					},
					6,
				)
				board.projectChat.of = () => undefined
				const pressed = yield* call(BEN, "POST", link)
				assert.notStrictEqual(pressed.status, 201)
				assert.isTrue(sent.some((each) => each.line === "POST /v1/inbound_channels"))
				assert.isTrue(sent.some((each) => each.line.startsWith("DELETE /v1/inbound_channels/inc_")))
			}),
	)

	it.effect(
		"takes up a session its channel started as that member's, once, marked as from the app",
		() =>
			Effect.gen(function* () {
				const { sql, board, sessions, conversations, call, adopt } = yield* setUp()
				yield* call(BEN, "POST", link)
				const channel = board.projectChat.of("p", BEN)?.id ?? ""
				sessions.set("sess_a", { agent: "agent_code", metadata: {}, title: "Fix the build" })
				conversations.set(channel, ["sess_a"])
				assert.strictEqual(yield* adopt("sess_a", 100), "taken")
				const taken = board.code.onRun("sess_a")
				assert.deepStrictEqual(
					[taken?.owner, taken?.project, taken?.title],
					[BEN, "p", "Fix the build"],
				)
				assert.isTrue(board.projectChat.fromApp([taken?.id ?? ""]).has(taken?.id ?? ""))
				// told again, it is known: nothing is made twice
				assert.strictEqual(yield* adopt("sess_a", 101), "known")
				assert.strictEqual(
					rows(sql, Schema.Struct({ n: Schema.Int }), "SELECT COUNT(*) AS n FROM code_sessions")[0]
						?.n,
					1,
				)
			}),
	)

	it.effect(
		"takes up a session the service says its channel made, and ends one of a channel taken away",
		() =>
			Effect.gen(function* () {
				const { board, sent, sessions, call, adopt, listFailing } = yield* setUp()
				yield* call(BEN, "POST", link)
				const channel = board.projectChat.of("p", BEN)?.id ?? ""
				// the session says its channel itself: the channel's conversations are not asked for
				listFailing(true)
				const made = { inbound_channel_id: channel, channel_conversation_id: "chc_1" }
				sessions.set("sess_m", { agent: "agent_code", metadata: made, title: "chatapp · D0" })
				assert.strictEqual(yield* adopt("sess_m", 100), "taken")
				const taken = board.code.onRun("sess_m")
				assert.deepStrictEqual([taken?.owner, taken?.title], [BEN, "From the chat app"])
				// a try of the channel from the service's own pages is nobody's session, and is left to end
				sessions.set("sess_t", {
					agent: "agent_code",
					metadata: { inbound_channel_id: channel, channel_test: "true" },
					title: null,
				})
				assert.strictEqual(yield* adopt("sess_t", 101), "not ours")
				yield* call(BEN, "DELETE")
				sessions.set("sess_n", { agent: "agent_code", metadata: made, title: "chatapp · D0" })
				assert.strictEqual(yield* adopt("sess_n", 102), "ended")
				assert.isUndefined(board.code.onRun("sess_n"))
				assert.isFalse(sent.some((each) => each.line === "POST /v1/sessions/sess_t/archive"))
			}),
	)

	it.effect(
		"leaves a run alone when it cannot read the channel's conversations, and takes it up when it can",
		() =>
			Effect.gen(function* () {
				const { board, sent, sessions, conversations, call, adopt, listFailing } = yield* setUp()
				yield* call(BEN, "POST", link)
				const channel = board.projectChat.of("p", BEN)?.id ?? ""
				sessions.set("sess_f", { agent: "agent_code", metadata: {}, title: "Fix it" })
				conversations.set(channel, ["sess_f"])
				// the list cannot be read: the run is not ended, nobody holds it, and the next call looks again
				listFailing(true)
				assert.strictEqual(yield* adopt("sess_f", 100), "unread")
				assert.isFalse(sent.some((each) => each.line === "POST /v1/sessions/sess_f/archive"))
				assert.isUndefined(board.code.onRun("sess_f"))
				listFailing(false)
				assert.strictEqual(yield* adopt("sess_f", 101), "taken")
				assert.strictEqual(board.code.onRun("sess_f")?.owner, BEN)
				// a session that cannot be read at all is left alone too
				assert.strictEqual(yield* adopt("sess_unreadable", 102), "unread")
				assert.isFalse(sent.some((each) => each.line.endsWith("/archive")))
			}),
	)

	it.effect(
		"ends a session of a channel it does not know or one taken away, and leaves kira's own and other agents' alone",
		() =>
			Effect.gen(function* () {
				const { board, sent, sessions, conversations, call, adopt } = yield* setUp()
				yield* call(BEN, "POST", link)
				const channel = board.projectChat.of("p", BEN)?.id ?? ""
				// on the project's agent, no channel names it
				sessions.set("sess_x", { agent: "agent_code", metadata: {}, title: null })
				assert.strictEqual(yield* adopt("sess_x", 100), "ended")
				assert.isTrue(sent.some((each) => each.line === "POST /v1/sessions/sess_x/archive"))
				assert.isUndefined(board.code.onRun("sess_x"))
				// its channel taken away: its session is ended, not Ben's
				sessions.set("sess_b", { agent: "agent_code", metadata: {}, title: null })
				conversations.set(channel, ["sess_b"])
				yield* call(BEN, "DELETE")
				assert.strictEqual(yield* adopt("sess_b", 101), "ended")
				assert.isUndefined(board.code.onRun("sess_b"))
				// kira's own session on the same agent says so; another agent's is not a chat app's
				sessions.set("sess_k", {
					agent: "agent_code",
					metadata: { kira_session: "code_1" },
					title: null,
				})
				sessions.set("sess_o", { agent: "agent_other", metadata: {}, title: null })
				assert.strictEqual(yield* adopt("sess_k", 102), "not ours")
				assert.strictEqual(yield* adopt("sess_o", 103), "not ours")
				assert.isFalse(sent.some((each) => each.line === "POST /v1/sessions/sess_k/archive"))
				assert.isFalse(sent.some((each) => each.line === "POST /v1/sessions/sess_o/archive"))
			}),
	)

	it.effect("a path that is no project of kira's is not this file's: the next routes try it", () =>
		Effect.gen(function* () {
			const { call } = yield* setUp()
			assert.strictEqual(
				(yield* call(BEN, "GET", undefined, "/api/projects/has space/chat-app")).status,
				0,
			)
			assert.strictEqual(
				(yield* call(BEN, "PUT", undefined, "/api/projects/has space/chat-app")).status,
				0,
			)
		}),
	)
})
