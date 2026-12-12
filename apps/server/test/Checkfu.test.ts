import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { CHANGE_TEXT_MOST } from "@kira/board/CodeFeed"
import { changeOf, covers, makeCheckfu } from "../src/Checkfu.ts"

// The host, stood in for by its answers: what a start asks of it for a session with a repository.

const REPO = "https://github.com/acme/api"

/** One page of a list, the only one. */
const page = (data: ReadonlyArray<unknown>) => ({ data, next_page: null })

/** A host that lists what it is given and keeps the session it is asked to make. */
const host = (credentials: ReadonlyArray<{ readonly id: string; readonly auth: unknown }>) => {
	const made: Array<string> = []
	const paths: Array<string> = []
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				const path = new URL(request.url).pathname
				paths.push(`${request.method} ${path}`)
				const answer = (body: unknown) =>
					HttpClientResponse.fromWeb(request, Response.json(body, { status: 200 }))
				if (request.method === "POST" && path === "/v1/sessions") {
					made.push(
						request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
					)
					return answer({ id: "cf_1" })
				}
				if (request.method === "POST") {
					return answer({ id: "made_1" })
				}
				if (path === "/v1/vaults") {
					return answer(page([{ id: "vault_old", archived_at: "2026-01-01" }, { id: "vault_1" }]))
				}
				if (path === "/v1/vaults/vault_1/credentials") {
					return answer(page(credentials))
				}
				return answer(page([]))
			}),
		),
	)
	return { made, paths, layer }
}

const start = (
	repo: string | undefined,
	layer: Layer.Layer<HttpClient.HttpClient>,
	more: { readonly environment?: string; readonly vaults?: ReadonlyArray<string> } = {},
) =>
	Effect.flatMap(
		makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, layer),
		(checkfu) =>
			checkfu.start({
				kiraId: "s1",
				attempt: "s1",
				model: "anthropic/m",
				title: "Go",
				text: "Build it",
				repo,
				...more,
			}),
	)

const prefix = (id: string, ...targets: ReadonlyArray<string>) => ({
	id,
	auth: { type: "static_secret", scope: { match: "prefix", targets } },
})

/** What the session was asked to mount and to use, from the body the host was sent. */
const asked = (made: ReadonlyArray<string>) => made[0] ?? ""

describe("a credential for a repository", () => {
	it("is one saved for that repository's whole address, not for something wider or beside it", () => {
		assert.isTrue(covers([REPO], REPO))
		assert.isTrue(covers(["https://github.com/acme/web", REPO], REPO))
		for (const other of [
			"https://github.com",
			"https://github.com/",
			"https://github.com/acme",
			"https://github.com/acme/",
			"https://github.com/acme/api-other",
			"https://github.com/acme/ap",
			"https://github.com/Acme/api",
		]) {
			assert.isFalse(covers([other], REPO), other)
		}
	})
})

describe("starting a run with a repository", () => {
	it.effect("mounts it with the host's credential for it, by id: no secret passes through", () =>
		Effect.gen(function* () {
			const { made, paths, layer } = host([
				prefix("cred_wide", "https://github.com/acme"),
				{ id: "cred_env", auth: { type: "environment_variable" } },
				prefix("cred_api", REPO),
			])
			assert.strictEqual(yield* start(REPO, layer), "cf_1")
			const body = asked(made)
			assert.include(body, `"resources":[{"type":"github_repository","url":"${REPO}"}]`)
			assert.include(body, '"vault_ids":["vault_1"]')
			assert.include(body, '"machine_credentials":[{"credential_id":"cred_api"}]')
			assert.notInclude(body, "authorization_token")
			// an archived vault is not read
			assert.notInclude(paths.join(" "), "vault_old")
		}),
	)

	it.effect(
		"mounts it bare when no credential is saved for it, and reads no vault with no repository",
		() =>
			Effect.gen(function* () {
				const none = host([prefix("cred_wide", "https://github.com/acme")])
				yield* start(REPO, none.layer)
				assert.include(asked(none.made), '"resources"')
				assert.notInclude(asked(none.made), "vault_ids")
				const bare = host([prefix("cred_api", REPO)])
				yield* start(undefined, bare.layer)
				assert.notInclude(asked(bare.made), "resources")
				assert.notInclude(bare.paths.join(" "), "/v1/vaults")
			}),
	)

	it.effect(
		"runs in the project's environment, with its vaults and the repository's, each once",
		() =>
			Effect.gen(function* () {
				const { made, layer } = host([prefix("cred_api", REPO)])
				yield* start(REPO, layer, { environment: "env_node", vaults: ["vault_npm", "vault_1"] })
				const body = asked(made)
				assert.include(body, '"environment_id":"env_node"')
				assert.include(body, '"vault_ids":["vault_npm","vault_1"]')
				assert.include(body, '"machine_credentials":[{"credential_id":"cred_api"}]')
			}),
	)
})

describe("what a tool call did to a file", () => {
	it("reads an edit, in the shapes agents give it, and a write as the whole file", () => {
		assert.deepStrictEqual(
			changeOf({ path: "a.ts", edits: [{ oldText: "one", newText: "two" }] }),
			{ path: "a.ts", edits: [{ before: "one", after: "two" }], whole: false, cut: false },
		)
		assert.deepStrictEqual(changeOf({ file_path: "b.ts", old_string: "x", new_string: "y" }), {
			path: "b.ts",
			edits: [{ before: "x", after: "y" }],
			whole: false,
			cut: false,
		})
		assert.deepStrictEqual(changeOf({ path: "c.ts", content: "all" }), {
			path: "c.ts",
			edits: [{ before: "", after: "all" }],
			whole: true,
			cut: false,
		})
	})

	it("is nothing for any other call, and cuts what is too long, saying so", () => {
		assert.isNull(changeOf({ path: "a.ts" }))
		assert.isNull(changeOf({ command: "ls" }))
		assert.isNull(changeOf(undefined))
		const long = changeOf({ path: "a.ts", content: "x".repeat(CHANGE_TEXT_MOST + 5) })
		assert.deepStrictEqual([long?.edits[0]?.after.length, long?.cut], [CHANGE_TEXT_MOST, true])
	})
})
