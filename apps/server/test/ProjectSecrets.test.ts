import { makeBoard } from "@kira/board/Board"
import { backup } from "@kira/board/Backup"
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
import { makeProjectSecretRoutes } from "../src/ProjectSecretRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

/** The secrets a project's page lists, by where each may go. */
const SecretsListed = Schema.fromJsonString(
	Schema.Struct({
		secrets: Schema.Array(Schema.Struct({ hosts: Schema.Array(Schema.String) })),
	}),
)

// A project's repository access and secrets: typed on kira's page, sent to the agent service into the
// project's own vault, and kept nowhere in kira.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const REPO = "https://github.com/acme/api"
const OTHER = "https://github.com/acme/web"
const TOKEN = "ghp-4d7a1c-never-shown"
const SECRET = "npm-9e22-never-shown"
const NEXT = "npm-7b31-the-one-after"

/** What a credential's `auth` holds, as the agent service gives it back: never the token. */
interface Auth {
	type: string
	name?: string
	allowed_hosts?: Array<string>
	scope?: { match: string; targets: Array<string> }
}

interface Credential {
	id: string
	created_at: string
	archived_at: string | null
	display_name: string
	auth: Auth
	metadata: Record<string, string>
}

/** The agent service: vaults (each its own credentials), and what it was sent. */
const setUp = (
	lends: Parameters<typeof makeProjectSecretRoutes>[2] = { tokenFor: () => Effect.undefined },
) =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		board.projects.create({ id: "pa", title: "Alpha" }, person(ADA, 2), "k1")
		board.projects.create({ id: "pb", title: "Beta" }, person(ADA, 3), "k2")
		board.projects.edit("pa", "repo", null, REPO, person(ADA, 4), "k3")
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		const vaults: Array<{ id: string; project: string }> = []
		const held = new Map<string, Array<Credential>>()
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
					if (request.method === "GET" && path === "/v1/vaults") {
						return answer(200, {
							data: vaults.map((each) => ({
								id: each.id,
								archived_at: null,
								metadata: { kira: "project_vault", kira_project: each.project },
							})),
							next_page: null,
						})
					}
					if (request.method === "POST" && path === "/v1/vaults") {
						const made = JSON.parse(body)
						const id = `vlt_${vaults.length + 1}`
						vaults.push({ id, project: made.metadata.kira_project })
						held.set(id, [])
						return answer(200, { id })
					}
					const list = /^\/v1\/vaults\/(vlt_\d+)\/credentials$/u.exec(path)
					if (request.method === "GET" && list !== null) {
						return answer(200, {
							data: (held.get(list[1] ?? "") ?? []).filter((each) => each.archived_at === null),
							next_page: null,
						})
					}
					if (request.method === "POST" && list !== null) {
						const made = JSON.parse(body)
						const all = held.get(list[1] ?? "") ?? []
						const id = `cred_${[...held.values()].flat().length + 1}`
						// the host never gives a token back
						all.push({
							id,
							created_at: "2026-12-15T10:00:00.000Z",
							archived_at: null,
							display_name: made.display_name,
							auth: { ...made.auth, token: undefined },
							metadata: made.metadata,
						})
						return answer(200, { id })
					}
					const archive = /^\/v1\/vaults\/(vlt_\d+)\/credentials\/(cred_\d+)\/archive$/u.exec(path)
					if (request.method === "POST" && archive !== null) {
						const found = (held.get(archive[1] ?? "") ?? []).find((each) => each.id === archive[2])
						if (found !== undefined) {
							found.archived_at = "2026-12-15T11:00:00.000Z"
						}
						return answer(200, {})
					}
					if (
						request.method === "POST" &&
						/^\/v1\/vaults\/vlt_\d+\/credentials\/cred_\d+$/u.test(path)
					) {
						return answer(200, {})
					}
					return answer(404, { error: { message: "no" } })
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(makeProjectSecretRoutes(board, checkfu, lends))
		const call = (who: string | null, method: string, path: string, body?: unknown) =>
			Effect.flatMap(
				answeredBy(
					routes,
					new Request(`http://kira${path}`, {
						method,
						headers: who === null ? {} : { [ACTOR_HEADER]: who },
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
		return { sql, board, sent, vaults, held, call, everything }
	})

const REPO_PATH = "/api/projects/pa/repo-access"
const SECRETS = "/api/projects/pa/secrets"

describe("a project's repository access", () => {
	it.effect(
		"is given by the workspace's GitHub app at the lead's yes, until a token replaces it",
		() =>
			Effect.gen(function* () {
				const asked: Array<string> = []
				const kira = yield* setUp({
					tokenFor: (repo) =>
						Effect.sync(() => {
							asked.push(repo)
							return { token: Redacted.make("ghs_lent"), until: 3_600_000 }
						}),
				})
				kira.board.github.added(70, [{ name: "Acme/API", private: true }])
				const before = yield* kira.call(BEN, "GET", REPO_PATH)
				assert.deepStrictEqual(JSON.parse(before.said), { _tag: "None", canApp: true })
				// a project's lead decides, and nothing is asked of GitHub for anyone else
				kira.board.projects.edit("pa", "lead", null, ADA, person(ADA, 5), "k4")
				assert.strictEqual((yield* kira.call(BEN, "PUT", REPO_PATH, { app: true })).status, 403)
				assert.isEmpty(asked)
				const set = yield* kira.call(ADA, "PUT", REPO_PATH, { app: true })
				assert.deepInclude(JSON.parse(set.said), { _tag: "Set", byApp: true })
				assert.deepStrictEqual(asked, [REPO])
				const made = kira.sent.find((each) => each.line === "POST /v1/vaults/vlt_1/credentials")
				assert.strictEqual(JSON.parse(made?.body ?? "{}").auth.token, "ghs_lent")
				assert.notInclude([kira.everything(), set.said].join(), "ghs_lent")
				assert.deepInclude(kira.board.github.lent("pa"), { repo: REPO, until: 3_600_000 })
				const pasted = yield* kira.call(ADA, "PUT", REPO_PATH, { value: TOKEN })
				assert.notProperty(JSON.parse(pasted.said), "byApp")
				assert.isUndefined(kira.board.github.lent("pa"))
			}),
	)

	it.effect("is refused in words where the app is not on the repository", () =>
		Effect.gen(function* () {
			const { call, sent } = yield* setUp()
			const refused = yield* call(ADA, "PUT", REPO_PATH, { app: true })
			assert.strictEqual(refused.status, 409)
			assert.include(refused.said, "isn't on this repository")
			assert.isEmpty(sent.filter(({ line }) => line.startsWith("POST")))
		}),
	)

	it.effect(
		"goes to the project's own vault, scoped to its repository, and is kept nowhere in kira",
		() =>
			Effect.gen(function* () {
				const { sql, board, sent, held, call, everything } = yield* setUp()
				const before = yield* call(ADA, "GET", REPO_PATH)
				assert.deepStrictEqual(JSON.parse(before.said), { _tag: "None" })
				// nothing is made on the host to answer a read
				assert.deepStrictEqual(
					sent.map((each) => each.line),
					["GET /v1/vaults"],
				)
				const set = yield* call(ADA, "PUT", REPO_PATH, { value: TOKEN, repo: OTHER, scope: "x" })
				assert.strictEqual(set.status, 200)
				const [credential] = held.get("vlt_1") ?? []
				// bound to the repository the project has, never one a form names; by name, not address
				assert.deepStrictEqual(credential?.auth.scope, { match: "prefix", targets: [REPO] })
				assert.deepStrictEqual(credential?.metadata, {
					kira_key: "repository",
					kira_project: "pa",
					kira_set_by: "Ada",
				})
				const made = sent.find((each) => each.line === "POST /v1/vaults/vlt_1/credentials")
				assert.strictEqual(JSON.parse(made?.body ?? "{}").auth.token, TOKEN)
				assert.deepStrictEqual(JSON.parse(set.said), {
					_tag: "Set",
					repo: REPO,
					by: "Ada",
					at: "2026-12-15T10:00:00.000Z",
				})
				// the project lists its own vault, in its history
				assert.strictEqual(board.projects.get("pa")?.vaults, "vlt_1")
				// the value is in no row, answer or backup
				const everywhere = [everything(), JSON.stringify(backup(sql)), before.said, set.said].join(
					"\n",
				)
				assert.notInclude(everywhere, TOKEN)
				assert.notInclude(everywhere, 'ada@example.com"' + TOKEN)
			}),
	)

	it.effect("takes a new value for the same repository, and goes when asked", () =>
		Effect.gen(function* () {
			const { sent, held, call } = yield* setUp()
			yield* call(ADA, "PUT", REPO_PATH, { value: TOKEN })
			const again = yield* call(ADA, "PUT", REPO_PATH, { value: NEXT })
			assert.strictEqual(again.status, 200)
			// replaced in place, not added again
			assert.strictEqual((held.get("vlt_1") ?? []).length, 1)
			assert.isTrue(
				sent.some((each) => /POST \/v1\/vaults\/vlt_1\/credentials\/cred_1$/u.test(each.line)),
			)
			const gone = yield* call(ADA, "DELETE", REPO_PATH)
			assert.deepStrictEqual(JSON.parse(gone.said), { _tag: "None" })
			assert.strictEqual(held.get("vlt_1")?.[0]?.archived_at, "2026-12-15T11:00:00.000Z")
		}),
	)

	it.effect(
		"does not go with a repository whose address was changed: it says it was for the old one",
		() =>
			Effect.gen(function* () {
				const { board, held, call } = yield* setUp()
				yield* call(ADA, "PUT", REPO_PATH, { value: TOKEN })
				board.projects.edit("pa", "repo", REPO, OTHER, person(ADA, 9), "k9")
				const state = yield* call(ADA, "GET", REPO_PATH)
				assert.deepStrictEqual(JSON.parse(state.said), {
					_tag: "ForAnother",
					was: REPO,
					by: "Ada",
					at: "2026-12-15T10:00:00.000Z",
				})
				// asked again, it is for the new one and the old does not stay beside it
				const set = yield* call(ADA, "PUT", REPO_PATH, { value: NEXT })
				assert.strictEqual(JSON.parse(set.said).repo, OTHER)
				const live = (held.get("vlt_1") ?? []).filter((each) => each.archived_at === null)
				assert.deepStrictEqual(
					live.map((each) => each.auth.scope?.targets),
					[[OTHER]],
				)
			}),
	)

	it.effect(
		"is for whoever may set a project's vaults, before anything reaches the host, and needs a repository",
		() =>
			Effect.gen(function* () {
				const { sent, call } = yield* setUp()
				assert.strictEqual((yield* call(null, "PUT", REPO_PATH, { value: TOKEN })).status, 401)
				// Ben is not Alpha's maker or lead
				assert.strictEqual((yield* call(BEN, "PUT", REPO_PATH, { value: TOKEN })).status, 403)
				assert.strictEqual((yield* call(BEN, "DELETE", REPO_PATH)).status, 403)
				assert.deepStrictEqual(
					sent.filter((each) => each.line.startsWith("POST")),
					[],
				)
				// a project with none has no repository to give access to
				const none = yield* call(ADA, "PUT", "/api/projects/pb/repo-access", { value: TOKEN })
				assert.strictEqual(none.status, 409)
				assert.strictEqual((yield* call(ADA, "PUT", REPO_PATH, { value: "short" })).status, 400)
				assert.strictEqual(
					(yield* call(ADA, "PUT", "/api/projects/nope/repo-access", { value: TOKEN })).status,
					404,
				)
			}),
	)
})

describe("a project's secrets", () => {
	const GIVEN = { value: SECRET, hosts: ["registry.npmjs.org"] }

	it.effect(
		"are variables whose token goes only to the hosts named, listed by name and host alone",
		() =>
			Effect.gen(function* () {
				const { sql, board, held, call, everything } = yield* setUp()
				const set = yield* call(ADA, "PUT", `${SECRETS}/NPM_TOKEN`, GIVEN)
				assert.strictEqual(set.status, 200)
				const [credential] = held.get("vlt_1") ?? []
				assert.deepStrictEqual(credential?.auth.type, "environment_variable")
				assert.deepStrictEqual(credential?.auth.name, "NPM_TOKEN")
				assert.deepStrictEqual(credential?.auth.allowed_hosts, ["registry.npmjs.org"])
				assert.deepStrictEqual(JSON.parse(set.said), {
					secrets: [
						{
							name: "NPM_TOKEN",
							hosts: ["registry.npmjs.org"],
							by: "Ada",
							at: "2026-12-15T10:00:00.000Z",
						},
					],
				})
				assert.strictEqual(board.projects.get("pa")?.vaults, "vlt_1")
				const everywhere = [everything(), JSON.stringify(backup(sql)), set.said].join("\n")
				assert.notInclude(everywhere, SECRET)
			}),
	)

	it.effect(
		"cannot be saved without a host, with a wildcard, or under a name the machine owns",
		() =>
			Effect.gen(function* () {
				const { sent, call } = yield* setUp()
				for (const [name, body] of [
					["NPM_TOKEN", { value: SECRET, hosts: [] }],
					["NPM_TOKEN", { value: SECRET }],
					["NPM_TOKEN", { value: SECRET, hosts: ["*.npmjs.org"] }],
					["NPM_TOKEN", { value: SECRET, hosts: ["https://registry.npmjs.org"] }],
					["PATH", GIVEN_BODY()],
					["GIT_ASKPASS", GIVEN_BODY()],
					["lower", GIVEN_BODY()],
					["NPM_TOKEN", { value: "short", hosts: ["registry.npmjs.org"] }],
				] as const) {
					assert.strictEqual(
						(yield* call(ADA, "PUT", `${SECRETS}/${name}`, body)).status,
						400,
						name,
					)
				}
				assert.deepStrictEqual(
					sent.filter((each) => each.line.startsWith("POST")),
					[],
				)
			}),
	)

	it.effect(
		"take a new value on the same hosts in place, and new hosts as a new credential before the old one goes",
		() =>
			Effect.gen(function* () {
				const { sent, held, call } = yield* setUp()
				yield* call(ADA, "PUT", `${SECRETS}/NPM_TOKEN`, GIVEN)
				yield* call(ADA, "PUT", `${SECRETS}/NPM_TOKEN`, {
					value: NEXT,
					hosts: ["registry.npmjs.org"],
				})
				assert.strictEqual((held.get("vlt_1") ?? []).length, 1)
				assert.isTrue(sent.some((each) => /credentials\/cred_1$/u.test(each.line)))
				const moved = yield* call(ADA, "PUT", `${SECRETS}/NPM_TOKEN`, {
					value: NEXT,
					hosts: ["registry.npmjs.org", "npm.pkg.example.com"],
				})
				const { secrets } = yield* Schema.decodeEffect(SecretsListed)(moved.said)
				assert.deepStrictEqual(
					secrets.map((each) => each.hosts),
					[["registry.npmjs.org", "npm.pkg.example.com"]],
				)
				assert.strictEqual(
					(held.get("vlt_1") ?? []).filter((each) => each.archived_at === null).length,
					1,
				)
				const gone = yield* call(ADA, "DELETE", `${SECRETS}/NPM_TOKEN`)
				assert.deepStrictEqual(JSON.parse(gone.said), { secrets: [] })
			}),
	)

	it.effect("are a project's own: another project's list does not hold them, nor its vault", () =>
		Effect.gen(function* () {
			const { board, call } = yield* setUp()
			yield* call(ADA, "PUT", `${SECRETS}/NPM_TOKEN`, GIVEN)
			const beta = yield* call(ADA, "GET", "/api/projects/pb/secrets")
			assert.deepStrictEqual(JSON.parse(beta.said), { secrets: [] })
			assert.isNull(board.projects.get("pb")?.vaults ?? null)
			// Ben may read the names, never set or take one away
			assert.strictEqual((yield* call(BEN, "GET", SECRETS)).status, 200)
			assert.strictEqual((yield* call(BEN, "PUT", `${SECRETS}/OTHER_KEY`, GIVEN)).status, 403)
			assert.strictEqual((yield* call(BEN, "DELETE", `${SECRETS}/NPM_TOKEN`)).status, 403)
		}),
	)
})

const GIVEN_BODY = () => ({ value: SECRET, hosts: ["registry.npmjs.org"] })
