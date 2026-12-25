import { backup } from "@kira/board/Backup"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { SecretsListed } from "@kira/wire/ProjectApi"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { rows } from "../../../packages/board/src/Sql.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotSecretRoutes } from "../src/BotSecretRoutes.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { botToolsFor } from "../src/CheckfuTools.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A bot's own secrets: typed on its page, sent to the agent service into the bot's own vault, and kept
// nowhere in kira but as the fact that there is one.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = "agent_0123456789abcdef0123456789abcdef"
const VALUE = "acme-9e22-never-shown"
const NEXT = "acme-7b31-the-one-after"
const PATH = `/api/bots/${MAX}/secrets`
const GIVEN = { value: VALUE, hosts: ["api.acme.test"] }

type Service = NonNullable<Parameters<typeof makeBotSecretRoutes>[1]>
type Kept = Effect.Success<ReturnType<Service["credentials"]>>[number]

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	/** what the vault holds beside: the bot's own door key */
	const door: Kept = {
		id: "cred_door",
		display_name: "kira",
		auth: { type: "static_bearer" },
		metadata: { kira_key: "door" },
	}
	let held: ReadonlyArray<Kept> = [door]
	let refusing = false
	const values = new Map<string, string>()
	/** whether the board knew of a secret as each value arrived */
	const known: Array<boolean> = []
	const knows = () => board.hosted.work().some((each) => each.bot.id === MAX && each.secrets)
	const service: Service = {
		credentials: () => Effect.sync(() => held),
		addSecret: (_vault, secret, value) =>
			Effect.suspend(() => {
				known.push(knows())
				if (refusing) {
					return Effect.fail(
						new CheckfuError({ status: 400, message: `not ${Redacted.value(value)}` }),
					)
				}
				const id = `cred_${values.size + 1}`
				values.set(id, Redacted.value(value))
				held = [
					...held,
					{
						id,
						display_name: secret.name,
						created_at: "2026-12-24T10:00:00.000Z",
						auth: {
							type: "environment_variable",
							name: secret.name,
							allowed_hosts: secret.hosts,
							send: { type: "header", name: secret.header, value: `${secret.before}{token}` },
						},
						metadata: { ...secret.kept, kira_set_by: secret.by },
					},
				]
				return Effect.succeed(id)
			}),
		replaceSecret: ({ credential }, value) =>
			Effect.sync(() => {
				values.set(credential, Redacted.value(value))
				return true
			}),
		removeKey: (_vault, credential) =>
			Effect.sync(() => {
				values.delete(credential)
				held = held.filter((each) => each.id !== credential)
			}),
	}
	const routes = builtOf(makeBotSecretRoutes(board, service).calls)
	const call = (who: string, method: string, path: string, body?: unknown) =>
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
		JSON.stringify([
			backup(sql),
			rows(
				sql,
				Schema.Struct({ name: Schema.String }),
				"SELECT name FROM sqlite_master WHERE type = 'table'",
			).map(({ name }) =>
				rows(sql, Schema.Record(Schema.String, Schema.Unknown), `SELECT * FROM "${name}"`),
			),
		])
	return {
		board,
		call,
		everything,
		held: () => held,
		values,
		known,
		knows,
		refuse: () => {
			refusing = true
		},
	}
}

const made = (board: ReturnType<typeof setUp>["board"]) =>
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_max", keyDigest: "d1" }, 3)
const listed = (said: string) =>
	Effect.map(Schema.decodeEffect(Schema.fromJsonString(SecretsListed))(said), (all) => all.secrets)

describe("a bot's own secrets", () => {
	it.effect("go to its own vault, and kira keeps no name of one and no value", () =>
		Effect.gen(function* () {
			const { board, call, everything, held, known, knows } = setUp()
			made(board)
			const set = yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, { ...GIVEN, header: "X-Api-Key" })
			assert.strictEqual(set.status, 200, set.said)
			assert.deepStrictEqual(yield* listed(set.said), [
				{
					name: "ACME_KEY",
					hosts: ["api.acme.test"],
					header: "X-Api-Key",
					by: "Ada",
					at: "2026-12-24T10:00:00.000Z",
				},
			])
			const kept = held().at(-1)
			assert.deepInclude(kept?.metadata, { kira_key: "bot_secret", kira_bot: MAX })
			assert.deepStrictEqual(kept?.auth.send, {
				type: "header",
				name: "X-Api-Key",
				value: "{token}",
			})
			// the board was told before the value left, so no conversation starts unasked with it
			assert.deepStrictEqual(known, [true])
			assert.isTrue(knows())
			assert.notInclude([everything(), set.said].join(), VALUE)
			assert.notInclude(everything(), "ACME_KEY")
		}),
	)

	it.effect("are its person's alone: a teammate it is shared with sees and changes none", () =>
		Effect.gen(function* () {
			const { board, call, values } = setUp()
			assert.strictEqual((yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)).status, 409)
			made(board)
			board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)
			for (const [method, path, body] of [
				["GET", PATH, undefined],
				["PUT", `${PATH}/OTHER_KEY`, GIVEN],
				["DELETE", `${PATH}/ACME_KEY`, undefined],
			] as const) {
				const refused = yield* call(BEN, method, path, body)
				assert.strictEqual(refused.status, 404, method)
				assert.notInclude(refused.said, "ACME_KEY")
			}
			assert.strictEqual(values.size, 1)
		}),
	)

	it.effect("are replaced in place, and one host never has two", () =>
		Effect.gen(function* () {
			const { board, call, values } = setUp()
			made(board)
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, { ...GIVEN, value: NEXT })
			assert.deepStrictEqual([...values], [["cred_1", NEXT]])
			const second = yield* call(ADA, "PUT", `${PATH}/SECOND_KEY`, {
				value: VALUE,
				hosts: ["API.acme.test"],
			})
			assert.strictEqual(second.status, 409)
			assert.include(second.said, "ACME_KEY already goes to API.acme.test")
			const same = yield* call(ADA, "PUT", `${PATH}/SECOND_KEY`, GIVEN)
			assert.strictEqual(same.status, 409)
			assert.include(same.said, "ACME_KEY already goes to api.acme.test")
			// sent another way, it is a new credential and the old one goes
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, { ...GIVEN, header: "X-Api-Key" })
			assert.deepStrictEqual([...values.values()], [VALUE])
		}),
	)

	it.effect("go from the service when taken away, and the last one frees the bot's commands", () =>
		Effect.gen(function* () {
			const { board, call, held, knows } = setUp()
			made(board)
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)
			const gone = yield* call(ADA, "DELETE", `${PATH}/ACME_KEY`)
			assert.isEmpty(yield* listed(gone.said))
			// its door key is not a secret of its own: it stays
			assert.deepStrictEqual(
				held().map((each) => each.id),
				["cred_door"],
			)
			assert.isFalse(knows())
		}),
	)

	it.effect("settle what a restored workspace says of them when their list is read", () =>
		Effect.gen(function* () {
			const { board, call, knows } = setUp()
			made(board)
			yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)
			// as a backup from before it was given says it
			board.hosted.holdsSecrets(MAX, false, 10)
			assert.isFalse(knows())
			yield* call(ADA, "GET", PATH)
			assert.isTrue(knows())
			yield* call(ADA, "DELETE", `${PATH}/ACME_KEY`)
			// and as one from before it was taken away does
			board.hosted.holdsSecrets(MAX, true, 20)
			yield* call(ADA, "GET", PATH)
			assert.isFalse(knows())
		}),
	)

	it.effect("say nothing of what the service refused, and leave the bot as it was", () =>
		Effect.gen(function* () {
			const { board, call, knows, refuse } = setUp()
			made(board)
			refuse()
			const refused = yield* call(ADA, "PUT", `${PATH}/ACME_KEY`, GIVEN)
			assert.strictEqual(refused.status, 502)
			assert.notInclude(refused.said, VALUE)
			assert.isFalse(knows())
		}),
	)

	it("have the bot ask before each command, unless its person trusts it", () => {
		const asks = (...given: Parameters<typeof botToolsFor>) =>
			JSON.stringify(botToolsFor(...given)).includes(
				'{"name":"bash","permission_policy":{"type":"always_ask"',
			)
		assert.isFalse(asks("usual"))
		assert.isTrue(asks("usual", [], true))
		assert.isTrue(asks("careful", [], true))
		assert.isTrue(asks("reviewed", [], true))
		assert.isFalse(asks("free", [], true))
		// one whose computer is off has no command to ask about
		assert.isFalse(asks("usual", ["computer"], true))
	})
})
