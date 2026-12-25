import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import type { ShellsTold, ShellsWant } from "@kira/board/MachineWords"
import { person } from "@kira/board/Values"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { LandAnswer } from "../src/Relay.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { NOT_CONNECTED } from "./offlineMachine.ts"

// Who is let near the shells of a session on a person's machine. The machine is not here: what it
// would answer is given, and what it was asked is kept. What it opens is the connector's to hold to,
// and tested there (apps/connector/test/Shells.test.ts).

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"b".repeat(32)}`
const ID = "code_shells"
const SHELL = `shell_${"a".repeat(16)}`
const ONE = { _tag: "Shells", shells: [{ id: SHELL, number: 1 }] } as const

const setUp = (answer: LandAnswer<ShellsTold> = { _tag: "Answered", outcome: ONE }) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.machines.saidAcp(MINI, true)
	board.code.start(
		{ id: ID, title: "Fix login", machine: MINI, harness: "acp" },
		person(ADA, 3),
		"k1",
	)
	board.code.placed(ID, "t1", person(ADA, 4), "k2")
	const asked: Array<ShellsWant> = []
	const gate = makeMachineRoutes<string, never, never>(
		board,
		{
			put: () => Effect.void,
			get: () => Effect.succeed(null),
			delete: () => Effect.void,
		},
		undefined,
		{
			...NOT_CONNECTED,
			shells: (_machine, _session, want) =>
				Effect.sync(() => {
					asked.push(want)
					return answer
				}),
		},
	)
	const ask = (
		method: string,
		how: {
			readonly rest?: string
			readonly as?: string
			readonly body?: { readonly shell: string }
			readonly headers?: Readonly<Record<string, string>>
		} = {},
	) => {
		const path = `/api/code/sessions/${ID}/shells${how.rest ?? ""}`
		return Option.getOrThrow(gate.act(path, method)).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: how.as ?? ADA, ...how.headers },
						...(how.body === undefined ? {} : { body: JSON.stringify(how.body) }),
					}),
				),
			),
			Effect.provide(SecureRandom.layerWebCrypto),
			Effect.flatMap((response) => {
				const web = HttpServerResponse.toWeb(response)
				return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
			}),
		)
	}
	return { ask, asked, board }
}

const EVERY = [
	["GET", {}],
	["POST", { body: { shell: SHELL } }],
	["DELETE", { rest: `/${SHELL}` }],
] as const

describe("the shells of a session on a machine", () => {
	it.effect("are listed, opened and closed by its owner", () =>
		Effect.gen(function* () {
			const { ask, asked } = setUp()
			for (const [method, how] of EVERY) {
				assert.deepStrictEqual(yield* ask(method, how), { status: 200, said: JSON.stringify(ONE) })
			}
			assert.deepStrictEqual(asked, [
				{ _tag: "List" },
				{ _tag: "Open", shell: SHELL },
				{ _tag: "Close", shell: SHELL },
			])
		}),
	)

	it.effect("are nobody else's: no teammate, viewer, bot, key or app signed in as its owner", () =>
		Effect.gen(function* () {
			const { ask, asked, board } = setUp()
			for (const [method, how] of EVERY) {
				assert.strictEqual((yield* ask(method, { ...how, as: BEN })).status, 403)
				const app = yield* ask(method, { ...how, headers: { [AGENT_HEADER]: "An app" } })
				assert.strictEqual(app.status, 403)
				assert.include(app.said, "Only a person")
				const stranger = yield* ask(method, { ...how, as: "eve@example.com" })
				assert.strictEqual(stranger.status, 403)
				assert.include(stranger.said, "You aren't a member")
			}
			// its owner, once they may only look
			board.people.setRole(BEN, "owner", person(ADA, 5))
			board.people.setRole(ADA, "viewer", person(BEN, 6))
			for (const [method, how] of EVERY) {
				assert.strictEqual((yield* ask(method, how)).status, 403)
			}
			assert.deepStrictEqual(asked, [])
		}),
	)

	it.effect("are asked for only while it goes on, by an id that can be one", () =>
		Effect.gen(function* () {
			const { ask, asked, board } = setUp()
			assert.strictEqual((yield* ask("POST", { body: { shell: "../x" } })).status, 400)
			board.code.told(ID, "ended", person(ADA, 5), 5)
			for (const [method, how] of EVERY) {
				assert.strictEqual((yield* ask(method, how)).status, 409)
			}
			assert.deepStrictEqual(asked, [])
		}),
	)

	it.effect("say why there is none, and that their person has not allowed them there", () =>
		Effect.gen(function* () {
			const said = (answer: LandAnswer<ShellsTold>) => setUp(answer).ask("GET")
			assert.include((yield* said({ _tag: "Offline" })).said, "not connected")
			assert.include((yield* said({ _tag: "Outdated" })).said, "Update the connector")
			assert.include((yield* said({ _tag: "Unanswered" })).said, "did not answer")
			assert.deepStrictEqual(
				yield* said({ _tag: "Answered", outcome: { _tag: "Not", why: "Close one first." } }),
				{ status: 409, said: JSON.stringify({ error: "Close one first." }) },
			)
			assert.deepStrictEqual(yield* said({ _tag: "Answered", outcome: { _tag: "Off" } }), {
				status: 200,
				said: JSON.stringify({ _tag: "Off" }),
			})
		}),
	)
})
