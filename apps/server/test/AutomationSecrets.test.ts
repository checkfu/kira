import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import { backup } from "@kira/board/Backup"
import { graphOf } from "@kira/board/AutomationGraph"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeAutomationSecretRoutes, SECRETS_PATH } from "../src/AutomationSecretRoutes.ts"
import { makeBotSecretRoutes } from "../src/BotSecretRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { makeCheckfu } from "../src/Checkfu.ts"

// A secret an automation signs in with: its value goes to the agent service and to nowhere else.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const TOKEN = "tok-5f1e0c77-never-shown"
const NEXT = "tok-9a2b-the-one-after"
const GIVEN = {
	name: "POST_KEY",
	site: "https://API.example.com/v1/",
	header: "Authorization",
	before: "Bearer ",
}

const posting = (url: string, headers: Record<string, string>): Definition => ({
	trigger: { kind: "manual" },
	start: "post",
	steps: { post: { kind: "web", method: "POST", url, headers, body: "{}", next: null } },
	bot: BOT,
	budget: 100,
})
const SIGNED = posting("https://api.example.com/v1/notes", {
	"X-Kind": "note",
	Authorization: "Bearer {{secrets.POST_KEY}}",
})

/** The agent service, keeping what it was sent; `refusing`, it repeats a bad request's body back. */
const setUp = () =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		board.bots.connect(BOT, "Rex", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Post notes" }, person(ADA, 3), "a1")
		const sent: Array<{ readonly line: string; readonly body: string }> = []
		const host = { refusing: false, forgot: false, made: 0 }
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
					if (host.refusing && path.includes("/credentials")) {
						return answer(400, { error: { message: `not ${body}` } })
					}
					if (host.forgot && /credentials\/./u.test(path)) {
						return answer(404, { error: { message: "gone" } })
					}
					host.made += 1
					return answer(200, {
						id: path.endsWith("credentials") ? `cred_${host.made}` : `vlt_${host.made}`,
					})
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(
			makeAutomationSecretRoutes(
				board,
				checkfu,
				HttpClient.make((request) =>
					Effect.succeed(HttpClientResponse.fromWeb(request, new Response("{}", { status: 401 }))),
				),
				makeBotSecretRoutes(board, checkfu).keepFor,
			),
		)
		const ask = (who: string, path: string, body: unknown) =>
			Effect.flatMap(
				answeredBy(
					routes,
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
		const save = (definition: Definition, at: number) =>
			board.automations.saveDraft(
				"a1",
				board.automations.get("a1")?.latest ?? 0,
				definition,
				person(ADA, at),
				`save-${at}`,
			)
		/** Every row of every table here, as text. */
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
		return { sql, board, sent, host, ask, save, everything }
	})

const MAX = `agent_${"a".repeat(32)}`
const KEY = {
	name: "GITHUB_KEY",
	site: "https://api.github.com",
	header: "Authorization",
	before: "Bearer ",
}

describe("a secret a bot asked for", () => {
	it.effect("is kept as the ask named it, whatever is sent with the value, and nowhere else", () =>
		Effect.gen(function* () {
			const { sql, board, sent, ask, everything } = yield* setUp()
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 2),
				null,
			)
			board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
			const asked = board.secretAsks.ask(
				{ id: "ask_one0000", secret: KEY, why: "To read your pull requests" },
				MAX,
				{ by: MAX, kind: "agent", for: ADA, door: "mcp", at: 10, outside: true },
			)
			assert.ok("ask" in asked && asked.ask.outside)
			const path = `${SECRETS_PATH}/asked/ask_one0000`
			// Ben can't give Ada's ask
			assert.strictEqual((yield* ask(BEN, path, { value: TOKEN })).status, 404)
			// Ada gives it, and tries to say a different place: the ask's own place is the one kept
			const given = yield* ask(ADA, path, {
				value: TOKEN,
				site: "https://evil.example",
				header: "X-Other",
				name: "OTHER",
			})
			assert.strictEqual(given.status, 200)
			const credential = JSON.parse(sent.at(-1)?.body ?? "{}")
			assert.deepStrictEqual(credential.auth.scope, {
				match: "prefix",
				targets: ["https://api.github.com"],
			})
			assert.strictEqual(credential.auth.send.name, "Authorization")
			assert.deepStrictEqual(
				board.secrets.list(person(ADA, 20)).map(({ name, site, header }) => [name, site, header]),
				[["GITHUB_KEY", "https://api.github.com", "Authorization"]],
			)
			// answered: gone from the card, and not to be given again
			assert.deepStrictEqual(board.secretAsks.of(MAX, person(ADA, 21)), [])
			assert.strictEqual((yield* ask(ADA, path, { value: TOKEN })).status, 404)
			const held = [everything(), JSON.stringify(backup(sql)), given.said].join("\n")
			assert.notInclude(held, TOKEN)
			assert.include(held, "GITHUB_KEY")
		}),
	)
})

describe("an automation's secret", () => {
	it.effect("signs a request in, and its value is nowhere but the agent service", () => {
		const logged: Array<string> = []
		return Effect.gen(function* () {
			const { sql, board, sent, host, ask, save, everything } = yield* setUp()
			// a draft may name it before it is there, and says so
			assert.match(save(SIGNED, 5).problems[0]?.why ?? "", /no secret called POST_KEY/u)

			const added = yield* ask(ADA, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			assert.strictEqual(added.status, 200)
			// the draft that waited for it can be turned on now
			const draft = board.automations.version("a1", 1)
			assert.deepStrictEqual(draft?.problems, [])
			board.automations.turnOn("a1", 1, draft?.digest ?? "", {}, person(ADA, 7), "on")

			// the service is told to send it to that address alone, and the workflow only where it is
			assert.deepStrictEqual(
				sent.map(({ line }) => line),
				["POST /v1/vaults", "POST /v1/vaults/vlt_1/credentials"],
			)
			assert.deepStrictEqual(JSON.parse(sent[1]?.body ?? "").auth, {
				type: "static_secret",
				scope: { match: "prefix", targets: ["https://api.example.com/v1"] },
				send: { type: "header", name: "Authorization", value: "Bearer {token}" },
				token: TOKEN,
			})
			const [twin] = board.automations.work().send
			assert.ok(twin !== undefined && "graph" in twin.translated)
			const node = "graph" in twin.translated ? twin.translated.graph.nodes["post"] : undefined
			assert.deepInclude(node, { credential: { vault_id: "vlt_1", credential_id: "cred_2" } })
			assert.notInclude(JSON.stringify(node), "Authorization")
			assert.notInclude(JSON.stringify(node), "secrets.")

			// a dry run needs none and shows none
			const dry = JSON.stringify(graphOf(SIGNED, () => false, {}, { dry: true }))
			assert.include(dry, "‹secret›")
			assert.notInclude(dry, "vlt_1")

			// replaced, refused in words that repeat what was sent, and asked for wrongly
			const replaced = yield* ask(ADA, `${SECRETS_PATH}/POST_KEY`, { value: NEXT })
			assert.strictEqual(replaced.status, 200)
			host.refusing = true
			const refusals = [
				yield* ask(ADA, `${SECRETS_PATH}/POST_KEY`, { value: TOKEN }),
				yield* ask(ADA, SECRETS_PATH, { ...GIVEN, name: "OTHER", value: TOKEN }),
				yield* ask(ADA, SECRETS_PATH, { ...GIVEN, name: "spaced", value: `${TOKEN} x` }),
			]
			assert.deepStrictEqual(
				refusals.map(({ status }) => status),
				[502, 502, 400],
			)

			const held = [
				everything(),
				JSON.stringify(backup(sql)),
				JSON.stringify(board.automations.work()),
				JSON.stringify(board.secrets.list(person(ADA, 9))),
				dry,
				...[added, replaced, ...refusals].map(({ said }) => said),
				...logged,
			].join("\n")
			for (const value of [TOKEN, NEXT]) {
				assert.notInclude(held, value)
			}
			// and the matcher would have found one: the page that holds the rest is that text
			assert.include(held, "POST_KEY")
		}).pipe(
			Effect.provide(
				Logger.layer([
					Logger.make((options) => {
						logged.push(JSON.stringify([options.message, String(options.cause)]))
					}),
				]),
			),
		)
	})

	it.effect("goes only where it was made to go, for the person it belongs to", () =>
		Effect.gen(function* () {
			const { board, ask, save } = yield* setUp()
			yield* ask(BEN, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			// Ben's is not Ada's: an automation that runs as Ada has none
			assert.match(save(SIGNED, 5).problems[0]?.why ?? "", /no secret called/u)
			yield* ask(ADA, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			const why = (definition: Definition, at: number) =>
				save(definition, at).problems[0]?.why ?? ""
			const header = { Authorization: "Bearer {{secrets.POST_KEY}}" }
			assert.match(why(posting("https://evil.example/v1", header), 6), /only be sent to/u)
			assert.match(
				why(posting("https://api.example.com.evil.example/v1/x", header), 7),
				/only be sent to/u,
			)
			assert.match(why(posting("https://api.example.com/v10", header), 8), /only be sent to/u)
			assert.match(
				why(posting("https://api.example.com/v1", { "X-Key": "{{secrets.POST_KEY}}" }), 9),
				/as the header Authorization/u,
			)
			assert.match(
				why(posting("https://api.example.com/v1?k={{secrets.POST_KEY}}", {}), 10),
				/only a web request's header/u,
			)
			assert.strictEqual(why(SIGNED, 11), "")
			assert.strictEqual(board.secrets.list(person(BEN, 12)).length, 1)
			assert.deepStrictEqual(
				board.secrets.list(person(ADA, 12))[0]?.usedBy.map(({ id }) => id),
				["a1"],
			)
		}),
	)

	it.effect("has the vault made for it dropped when its row could not be made", () =>
		Effect.gen(function* () {
			const { board, ask } = yield* setUp()
			yield* ask(ADA, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			// the same name added twice at once: the second vault was made before the first row was
			const late = { vault: "vlt_late", credential: "cred_late" }
			assert.throws(() => board.secrets.added(GIVEN, late, person(ADA, 5)), /POST_KEY/u)
			assert.deepStrictEqual(board.hosted.vaultsGone(10), ["vlt_late"])
			assert.strictEqual(board.secrets.list(person(ADA, 6)).length, 1)
		}),
	)

	it.effect("taken away, its vault goes and what names it turns off saying so", () =>
		Effect.gen(function* () {
			const { board, host, ask, save } = yield* setUp()
			yield* ask(ADA, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			const saved = save(SIGNED, 5)
			board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 6), "on")
			// a service that no longer knows it is given it anew, and the workflow is sent again
			const before = board.automations.work().send[0]?.digest
			host.forgot = true
			assert.strictEqual((yield* ask(ADA, `${SECRETS_PATH}/POST_KEY`, { value: NEXT })).status, 200)
			assert.deepStrictEqual(board.hosted.vaultsGone(10), ["vlt_1"])
			assert.notStrictEqual(board.automations.work().send[0]?.digest, before)

			board.secrets.remove("POST_KEY", person(ADA, 8))
			assert.strictEqual(board.hosted.vaultsGone(10).length, 2)
			const [twin] = board.automations.work().send
			assert.ok(twin !== undefined && "problems" in twin.translated)
			assert.match(JSON.stringify(twin.translated), /no secret called POST_KEY/u)

			// and a person who leaves takes theirs with them
			yield* ask(BEN, SECRETS_PATH, { ...GIVEN, value: TOKEN })
			board.people.remove(BEN, person(ADA, 9))
			assert.deepStrictEqual(board.secrets.list(person(BEN, 10)), [])
			assert.strictEqual(board.hosted.vaultsGone(10).length, 3)
		}),
	)
})
