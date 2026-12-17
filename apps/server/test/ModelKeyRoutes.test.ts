import { makeBoard } from "@kira/board/Board"
import { HOSTED_HARNESS } from "@kira/board/CodeSessions"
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
import { makeModelKeyRoutes } from "../src/ModelKeyRoutes.ts"
import { ModelKeysListed } from "@kira/wire/ModelKeysApi"
import { answeredBy, builtOf } from "./Calls.ts"

/** A refusal of the page's, as the wire says one: its words alone. */
const SaidError = Schema.Struct({ error: Schema.String })

// A workspace's model keys: typed on kira's page, sent to the agent service's vault of provider
// keys, and kept nowhere in kira — not in its database, its history, its answers or its words
// when the service refuses one. What kira keeps is history's line: who set, replaced or took
// away the key of which provider, and when.

const ADA = "ada@example.com"
const VALUE = "sk-4d7a1c-never-shown"
const NEXT = "sk-9e22-the-one-after"
const OPENAPI = {
	paths: {
		"/v1/provider_credentials": { get: {}, post: {} },
		"/v1/provider_credentials/{credential_id}": { get: {}, post: {}, delete: {} },
		"/v1/models": { get: {} },
		"/v1/agents": { get: {}, post: {} },
	},
}
const OPENAPI_WITHOUT = { paths: { "/v1/models": { get: {} } } }

/** One call of a page's, as its browser makes it: the answer's status and its words. */
const asked = (routes: ReturnType<typeof builtOf>, method: string, path: string, body?: unknown) =>
	Effect.flatMap(
		answeredBy(
			routes,
			new Request(`http://kira${path}`, {
				method,
				headers: {
					[ACTOR_HEADER]: ADA,
					...(body === undefined ? {} : { "content-type": "application/json" }),
				},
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

/** The agent service: provider keys it lists, saves, replaces and deletes, with `broken` failing everything. */
const setUp = (document: typeof OPENAPI | typeof OPENAPI_WITHOUT = OPENAPI) =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		const held: Array<{
			readonly id: string
			readonly provider: string
			readonly metadata: unknown
			readonly display_name: string
			readonly base_url: string | null
		}> = []
		let broken = false
		let replaced = 0
		const failingDeletes = new Set<string>()
		const agent = {
			id: "agent_1",
			version: 1,
			model: { id: "anthropic/claude-sonnet-5-5", provider_credential_id: null },
			metadata: {
				kira: "code",
				kira_harness: HOSTED_HARNESS,
				kira_provider: "anthropic",
				kira_plan: "2",
			},
			archived_at: null,
		}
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
					if (broken) {
						return answer(500, { error: { message: "the host is down" } })
					}
					if (request.method === "GET" && path === "/openapi.json") {
						return answer(200, document)
					}
					if (request.method === "GET" && path === "/v1/auth/verify") {
						return answer(200, { type: "authentication_verified" })
					}
					if (request.method === "GET" && path === "/v1/models") {
						return answer(200, {
							data: [{ id: "anthropic/claude-sonnet-5-5", provider: "anthropic" }],
							next_page: null,
						})
					}
					if (request.method === "GET" && path === "/v1/agents") {
						return answer(200, { data: [agent], next_page: null })
					}
					if (request.method === "POST" && /^\/v1\/agents\/[^/]+$/u.test(path)) {
						// what the agent is pinned to from then on, as kira sent it
						const said = JSON.parse(body)
						agent.model = said.model
						return answer(200, { id: agent.id })
					}
					if (request.method === "GET" && path === "/v1/provider_credentials") {
						return answer(200, { data: [...held], next_page: null })
					}
					if (request.method === "POST" && path === "/v1/provider_credentials") {
						const made = JSON.parse(body)
						if (made.key === "bad-bad-bad") {
							return answer(400, {
								type: "error",
								error: { type: "invalid_request_error", message: `refused: ${made.key}` },
								request_id: "standin",
							})
						}
						const id = `pcrd_${held.length + 1}`
						held.push({
							id,
							provider: made.provider,
							metadata: made.metadata,
							display_name: made.display_name,
							base_url: made.definition?.base_url ?? null,
						})
						return answer(201, { id })
					}
					const one = /^\/v1\/provider_credentials\/([^/]+)$/u.exec(path)
					if (one !== null) {
						const found = held.find((each) => each.id === one[1])
						if (found === undefined) {
							return answer(404, { error: { message: "no such key" } })
						}
						if (request.method === "POST") {
							replaced += 1
							return answer(200, { id: found.id })
						}
						if (request.method === "DELETE") {
							if (failingDeletes.has(found.id)) {
								return answer(500, { error: { message: "the host is down" } })
							}
							held.splice(
								held.findIndex((each) => each.id === found.id),
								1,
							)
							return answer(200, { id: found.id, type: "provider_credential_deleted" })
						}
						return answer(200, found)
					}
					return answer(404, { error: { message: "no" } })
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(makeModelKeyRoutes(board, checkfu))
		/** The whole of history, as lines of it: nothing of a key's value may be anywhere in it */
		const history = () =>
			rows(
				sql,
				Schema.Struct({
					type: Schema.String,
					field: Schema.String,
					was: Schema.String,
					now: Schema.String,
				}),
				"SELECT type, field, was, now FROM changes WHERE type = 'model_key' ORDER BY seq",
			)
		const kept = () =>
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					provider: Schema.String,
					by: Schema.NullOr(Schema.String),
				}),
				"SELECT id, provider, by FROM model_keys",
			)
		return {
			checkfu,
			sent,
			held,
			call: (method: string, path: string, body?: unknown) => asked(routes, method, path, body),
			history,
			kept,
			setBroken: (down: boolean) => {
				broken = down
			},
			failDelete: (id: string) => {
				failingDeletes.add(id)
			},
			replacedCount: () => replaced,
		}
	})

describe("model keys", () => {
	it.effect("is listed, none, where no agent service is set up", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			const routes = builtOf(makeModelKeyRoutes(board, undefined))
			const listed = yield* asked(routes, "GET", "/api/models/keys")
			assert.strictEqual(listed.status, 200)
			const said = yield* Schema.decodeUnknownEffect(ModelKeysListed)(JSON.parse(listed.said))
			assert.strictEqual(said.service.connected, false)
			assert.strictEqual(said.providers.length, 5)
			assert.ok(said.providers.every((provider) => provider.state === "none"))
			const refused = yield* asked(routes, "PUT", "/api/models/keys/openai", { value: VALUE })
			assert.strictEqual(refused.status, 409)
		}),
	)

	it.effect("is saved under the member's name, and history says so, never a value", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			const put = yield* t.call("PUT", "/api/models/keys/openai", { value: VALUE })
			assert.ok(put.status < 300, `status ${put.status}: ${put.said}`)
			const made = t.sent.find(({ line }) => line === "POST /v1/provider_credentials")
			assert.isDefined(made)
			const body = JSON.parse(made?.body ?? "{}")
			assert.strictEqual(body.provider, "openai")
			assert.strictEqual(body.display_name, "Kira · OpenAI")
			assert.strictEqual(body.metadata.kira, "model_key")
			assert.strictEqual(body.metadata.kira_set_by, "Ada")
			const listed = yield* t.call("GET", "/api/models/keys")
			const said = yield* Schema.decodeUnknownEffect(ModelKeysListed)(JSON.parse(listed.said))
			assert.strictEqual(said.service.connected, true)
			assert.strictEqual(said.service.canKeepKeys, true)
			const openai = said.providers.find((each) => each.id === "openai")
			assert.isDefined(openai)
			assert.strictEqual(openai.state, "key")
			assert.isDefined(openai.key)
			assert.strictEqual(openai.key.by, "Ada")
			const lines = t.history()
			assert.strictEqual(lines.length, 1)
			assert.strictEqual(lines[0]?.field, "created")
			assert.match(lines[0]?.now ?? "", /"provider":"openai"/u)
			assert.strictEqual(t.kept().length, 1)
			// the value is in the request the service took, and nowhere else in kira
			const everywhere = JSON.stringify([t.history(), t.kept(), t.sent.map(({ line }) => line)])
			assert.ok(!everywhere.includes(VALUE), "the value leaked into kira")
		}),
	)

	it.effect("is replaced under the id it had, and history says replaced", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			yield* t.call("PUT", "/api/models/keys/openai", { value: VALUE })
			const again = yield* t.call("PUT", "/api/models/keys/openai", { value: NEXT })
			assert.ok(again.status < 300, `status ${again.status}`)
			assert.isDefined(t.sent.find(({ line }) => line === "POST /v1/provider_credentials/pcrd_1"))
			assert.strictEqual(t.replacedCount(), 1)
			const lines = t.history()
			assert.strictEqual(lines.length, 2)
			assert.strictEqual(lines[1]?.field, "replaced")
		}),
	)

	it.effect("is taken away, and its row with it", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			yield* t.call("PUT", "/api/models/keys/openai", { value: VALUE })
			const dropped = yield* t.call("DELETE", "/api/models/keys/openai/pcrd_1")
			assert.ok(dropped.status < 300, `status ${dropped.status}`)
			assert.isDefined(t.sent.find(({ line }) => line === "DELETE /v1/provider_credentials/pcrd_1"))
			const lines = t.history()
			assert.strictEqual(lines.length, 2)
			assert.strictEqual(lines[1]?.field, "removed")
			assert.strictEqual(t.kept().length, 0)
			const listed = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const gone = listed.providers.find((each) => each.id === "openai")
			assert.isDefined(gone)
			assert.strictEqual(gone.state, "none")
		}),
	)

	it.effect(
		"a refused key is said in kira's words, with nothing saved and no value said again",
		() =>
			Effect.gen(function* () {
				const t = yield* setUp()
				const put = yield* t.call("PUT", "/api/models/keys/openai", { value: "bad-bad-bad" })
				assert.strictEqual(put.status, 400)
				assert.strictEqual(
					(yield* Schema.decodeUnknownEffect(SaidError)(JSON.parse(put.said))).error,
					"OpenAI refused that key. Check it and try again. Nothing was kept: paste the key again.",
				)
				assert.ok(!put.said.includes("bad-bad-bad"), "the service's own words came through")
				assert.strictEqual(t.held.length, 0)
				assert.strictEqual(t.history().length, 0)
			}),
	)

	// a host that fails is tried again: the sleeps run on the live clock, not the test's own
	it.live("a service that cannot be reached saves nothing, and says so", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			t.setBroken(true)
			const put = yield* t.call("PUT", "/api/models/keys/openai", { value: VALUE })
			assert.strictEqual(put.status, 502, `status ${put.status}: ${put.said}`)
			assert.match(put.said, /couldn't be reached/u)
			assert.strictEqual(t.held.length, 0)
			assert.strictEqual(t.history().length, 0)
		}),
	)

	it.effect("an older release says keys can't be kept from kira, and lists none", () =>
		Effect.gen(function* () {
			const t = yield* setUp(OPENAPI_WITHOUT)
			const listed = yield* t.call("GET", "/api/models/keys")
			const said = yield* Schema.decodeUnknownEffect(ModelKeysListed)(JSON.parse(listed.said))
			assert.strictEqual(said.service.connected, true)
			assert.strictEqual(said.service.canKeepKeys, false)
			assert.ok(said.providers.every((provider) => provider.state === "none"))
		}),
	)

	it.effect("a provider of one's own is described, and a known id is not taken twice", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			const made = yield* t.call("PUT", "/api/models/keys/acme-ai", {
				value: VALUE,
				definition: {
					name: "Acme",
					base_url: "https://api.acme.example/v1",
					format: "openai-completions",
				},
			})
			assert.ok(made.status < 300, `status ${made.status}`)
			assert.isDefined(t.sent.find(({ line }) => line === "POST /v1/provider_credentials"))
			const listed = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const own = listed.providers.find((each) => each.id === "acme-ai")
			assert.isDefined(own)
			assert.isDefined(own.baseUrl)
			assert.strictEqual(own.baseUrl, "https://api.acme.example/v1")
			const taken = yield* t.call("PUT", "/api/models/keys/openai", {
				value: VALUE,
				definition: {
					name: "Ours",
					base_url: "https://openai.example/v1",
					format: "openai-completions",
				},
			})
			assert.strictEqual(taken.status, 400)
			// a key of the workspace's own under its own id is replaced with no description sent
			const unknown = yield* t.call("PUT", "/api/models/keys/acme-ai", { value: VALUE })
			assert.ok(unknown.status < 300, `status ${unknown.status}`)
		}),
	)

	it.effect("a key kira saved stands before one saved elsewhere, and a replace keeps its id", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			t.held.push({
				id: "pcrd_dash",
				provider: "anthropic",
				metadata: {},
				display_name: "Set on the dashboard",
				base_url: null,
			})
			// the one the agent service lists first is not the one a replace touches: kira's own is
			yield* t.call("PUT", "/api/models/keys/anthropic", { value: VALUE })
			const listed = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const anthropic = listed.providers.find((each) => each.id === "anthropic")
			assert.isDefined(anthropic)
			assert.strictEqual(anthropic.state, "key")
			assert.isDefined(anthropic.key)
			const mine = anthropic.key.id
			const again = yield* t.call("PUT", "/api/models/keys/anthropic", { value: NEXT })
			assert.ok(again.status < 300, `status ${again.status}`)
			// the id kira's key has there is the one given a new value; the dashboard's is left alone
			assert.isDefined(t.sent.find(({ line }) => line === `POST /v1/provider_credentials/${mine}`))
			assert.ok(t.sent.every(({ line }) => line !== `POST /v1/provider_credentials/pcrd_dash`))
			const relisted = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const standing = relisted.providers.find((each) => each.id === "anthropic")
			assert.isDefined(standing)
			assert.isDefined(standing.key)
			assert.strictEqual(standing.key.id, mine)
			assert.ok(standing.others.some((other: { id: string }) => other.id === "pcrd_dash"))
		}),
	)

	it.effect(
		"a provider's address is fixed once saved: a moved description is refused, a same one replaces",
		() =>
			Effect.gen(function* () {
				const t = yield* setUp()
				const made = yield* t.call("PUT", "/api/models/keys/acme-ai", {
					value: VALUE,
					definition: {
						name: "Acme",
						base_url: "https://api.acme.example/v1",
						format: "openai-completions",
					},
				})
				assert.ok(made.status < 300, `status ${made.status}`)
				// the same address and format: only the key's value is put under the id it had
				const same = yield* t.call("PUT", "/api/models/keys/acme-ai", {
					value: NEXT,
					definition: {
						name: "Acme",
						base_url: "https://api.acme.example/v1",
						format: "openai-completions",
					},
				})
				assert.ok(same.status < 300, `status ${same.status}`)
				assert.strictEqual(t.replacedCount(), 1)
				// a moved address is refused, not quietly ignored
				const moved = yield* t.call("PUT", "/api/models/keys/acme-ai", {
					value: NEXT,
					definition: {
						name: "Acme",
						base_url: "https://api.acme.example/v2",
						format: "openai-completions",
					},
				})
				assert.strictEqual(moved.status, 409)
				assert.match(moved.said, /fixed once saved/u)
				assert.strictEqual(t.replacedCount(), 1)
			}),
	)

	it.effect("saving one Z.ai variant takes kira's key for the other back", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			yield* t.call("PUT", "/api/models/keys/zai", { value: VALUE })
			const both = yield* t.call("PUT", "/api/models/keys/zai-coding-plan", { value: NEXT })
			assert.ok(both.status < 300, `status ${both.status}`)
			// the general API's key is taken away on the service, with a line of history
			assert.isDefined(t.sent.find(({ line }) => line === "DELETE /v1/provider_credentials/pcrd_1"))
			const lines = t.history()
			assert.strictEqual(lines.length, 3)
			assert.strictEqual(lines[2]?.field, "removed")
			const standing = t.kept()
			assert.strictEqual(standing.length, 1)
			assert.strictEqual(standing[0]?.provider, "zai-coding-plan")
			const listed = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const zai = listed.providers.find((each) => each.id === "zai")
			assert.isDefined(zai)
			assert.strictEqual(zai.state, "key")
			assert.isDefined(zai.key)
			assert.strictEqual(zai.key.provider, "zai-coding-plan")
		}),
	)

	it.effect("a kira key wins over a dashboard key an agent is pinned to", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			t.held.push({
				id: "pcrd_dash",
				provider: "anthropic",
				metadata: {},
				display_name: "Set on the dashboard",
				base_url: null,
			})
			// an agent already pinned to the dashboard's key keeps it while nothing of kira's stands
			assert.strictEqual(yield* t.checkfu.keyFor("anthropic", "pcrd_dash"), "pcrd_dash")
			yield* t.call("PUT", "/api/models/keys/anthropic", { value: VALUE })
			// the kira key now speaks for the provider: it is what the agent is pinned to next
			assert.strictEqual(yield* t.checkfu.keyFor("anthropic", "pcrd_dash"), "pcrd_2")
			assert.strictEqual(yield* t.checkfu.keyFor("anthropic", "pcrd_2"), "pcrd_2")
			assert.strictEqual(yield* t.checkfu.keyFor("anthropic", null), "pcrd_2")
		}),
	)

	it.effect("a sibling variant that can't be taken back doesn't fail the save", () =>
		Effect.gen(function* () {
			const t = yield* setUp()
			yield* t.call("PUT", "/api/models/keys/zai", { value: VALUE })
			// the general API's key refuses to go: the save still stands, and the page still
			// offers its Remove under "Saved from kira"
			t.failDelete("pcrd_1")
			const saved = yield* t.call("PUT", "/api/models/keys/zai-coding-plan", { value: NEXT })
			assert.ok(saved.status < 300, `status ${saved.status}`)
			assert.isDefined(t.sent.find(({ line }) => line === "DELETE /v1/provider_credentials/pcrd_1"))
			const listed = yield* Schema.decodeUnknownEffect(ModelKeysListed)(
				JSON.parse((yield* t.call("GET", "/api/models/keys")).said),
			)
			const zai = listed.providers.find((each) => each.id === "zai")
			assert.isDefined(zai)
			assert.strictEqual(zai.state, "key")
			// both keys are said: one as the row's key, the other under "Saved from kira" with its
			// own Remove — which of the two is "the key" follows the service's list order
			const standing = [zai.key, ...zai.others].flatMap((each) => each?.id ?? []).toSorted()
			assert.deepStrictEqual(standing, ["pcrd_1", "pcrd_2"])
			assert.strictEqual(zai.others.length, 1)
			// history says the new key was set; it does not say the old one was taken away
			const lines = t.history()
			assert.strictEqual(lines.length, 2)
			assert.strictEqual(lines[1]?.field, "created")
			assert.strictEqual(t.kept().length, 2)
		}),
	)
})
