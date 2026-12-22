import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import type { TurnTold, TurnWant } from "@kira/board/SessionTurns"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { DatabaseSync } from "node:sqlite"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { LandAnswer } from "../src/Relay.ts"
import { putBackWords } from "../src/SessionTurnRoutes.ts"

// What a page asks of the turns of a session on a person's machine. The machine is not here: what it
// would answer is given, and what it was asked is kept.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"b".repeat(32)}`
const ID = "code_turns"
const NOW = "c".repeat(40)
const WORK = {
	files: [{ path: "src/login.ts", kind: "changed", lines: { added: 1, removed: 2 } }],
	more: 0,
} as const
const OFFLINE = { _tag: "Offline" } as const

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

const setUp = (answers: (want: TurnWant) => LandAnswer<TurnTold>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.code.start(
		{ id: ID, title: "Fix login", machine: MINI, harness: "codex" },
		person(ADA, 3),
		"k1",
	)
	board.code.placed(ID, "t1", person(ADA, 4), "k2")
	const asked: Array<TurnWant> = []
	const gate = makeMachineRoutes<string, never, never>(
		board,
		{
			put: () => Effect.void,
			get: () => Effect.succeed(null),
			delete: () => Effect.void,
		},
		undefined,
		{
			stop: () => Effect.succeed(OFFLINE),
			say: () => Effect.succeed(OFFLINE),
			forget: () => Effect.succeed({ _tag: "Offline" }),
			online: () => Effect.succeed(true),
			outdated: () => Effect.succeed(false),
			runs: () => Effect.succeed(false),
			carries: () => Effect.succeed(false),
			takesFiles: () => Effect.succeed(false),
			arrange: () => Effect.succeed(OFFLINE),
			poke: () => Effect.void,
			commit: () => Effect.succeed(OFFLINE),
			review: () => Effect.succeed(OFFLINE),
			push: () => Effect.succeed(OFFLINE),
			pushTo: () => Effect.succeed(OFFLINE),
			merge: () => Effect.succeed(OFFLINE),
			turns: (_machine, _session, want) =>
				Effect.sync(() => {
					asked.push(want)
					return answers(want)
				}),
		},
	)
	const ask = (
		method: string,
		rest: string,
		as: string,
		{ body, headers = {} }: { body?: object; headers?: Record<string, string> } = {},
	) => {
		const path = `/api/code/sessions/${ID}/turns${rest}`
		return Option.getOrThrow(gate.act(path.split("?")[0] ?? "", method)).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: as, ...headers },
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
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
	const waits = () => board.codeWaiting.list(ID, person(ADA, 5)).map(({ text }) => text)
	return { board, asked, ask, waits }
}

const machine = (want: TurnWant): LandAnswer<TurnTold> => {
	switch (want._tag) {
		case "List": {
			const turns = [{ number: 2, at: 20, why: "turn" as const }]
			return { _tag: "Answered", outcome: { _tag: "List", turns } }
		}
		case "Read": {
			return { _tag: "Answered", outcome: { _tag: "Read", work: WORK } }
		}
		case "File": {
			const patch = { _tag: "Shown", before: "a", after: want.path } as const
			return { _tag: "Answered", outcome: { _tag: "File", patch } }
		}
		case "Look": {
			return { _tag: "Answered", outcome: { _tag: "Look", work: WORK, now: NOW } }
		}
		case "PutBack": {
			return { _tag: "Answered", outcome: { _tag: "PutBack", work: WORK } }
		}
	}
}

const jsonOf = Schema.decodeSync(Schema.fromJsonString(Schema.Json))

describe("a machine session's turns", () => {
	it.effect("are read from its machine, for its owner alone", () =>
		Effect.gen(function* () {
			const { asked, ask } = setUp(machine)
			for (const rest of ["", "/2", "/2/file?path=a.txt", "/2/back"]) {
				assert.strictEqual((yield* ask("GET", rest, BEN)).status, 403)
			}
			assert.strictEqual((yield* ask("POST", "/2/back", BEN, { body: { now: NOW } })).status, 403)
			assert.deepStrictEqual(asked, [])

			const said = (rest: string) =>
				Effect.map(ask("GET", rest, ADA), (answer) => jsonOf(answer.said))
			assert.deepStrictEqual(yield* said(""), { turns: [{ number: 2, at: 20, why: "turn" }] })
			assert.deepStrictEqual(yield* said("/2"), WORK)
			assert.deepStrictEqual(yield* said("/2/file?path=src%2Fa.txt"), {
				_tag: "Shown",
				before: "a",
				after: "src/a.txt",
			})
			assert.deepStrictEqual(yield* said("/2/back"), { work: WORK, now: NOW })
			assert.strictEqual((yield* ask("GET", "/2/file", ADA)).status, 400)
		}),
	)

	it.effect(
		"puts files back on a person's press, and its agent is told in words its owner sees",
		() =>
			Effect.gen(function* () {
				const { asked, ask, waits } = setUp(machine)
				const app = { body: { now: NOW }, headers: { [AGENT_HEADER]: "agent_one" } }
				assert.strictEqual((yield* ask("POST", "/2/back", ADA, app)).status, 403)
				assert.strictEqual((yield* ask("POST", "/2/back", ADA, { body: {} })).status, 400)
				assert.deepStrictEqual(asked, [])
				const { status, said } = yield* ask("POST", "/2/back", ADA, { body: { now: NOW } })
				assert.strictEqual(`${status} ${said}`, '200 {"told":true}')
				assert.deepStrictEqual(asked, [{ _tag: "PutBack", turn: 2, now: NOW }])
				assert.deepStrictEqual(waits(), [putBackWords(WORK)])
			}),
	)

	it.effect("tells nobody when the session is over, and says why when it was not done", () =>
		Effect.gen(function* () {
			const over = setUp(machine)
			over.board.code.told(ID, "ended", person(ADA, 5), 5)
			const { said } = yield* over.ask("POST", "/2/back", ADA, { body: { now: NOW } })
			assert.strictEqual(said, '{"told":false}')

			const refused = setUp(() => ({
				_tag: "Answered",
				outcome: { _tag: "Not", why: "working" },
			}))
			const { status, said: why } = yield* refused.ask("POST", "/2/back", ADA, {
				body: { now: NOW },
			})
			assert.strictEqual(status, 409)
			assert.include(why, "Stop it first")
			assert.deepStrictEqual(refused.waits(), [])

			const old = yield* setUp(() => ({ _tag: "Outdated" })).ask("GET", "", ADA)
			assert.include(old.said, "Update the connector")
		}),
	)

	it("names the files that changed on one line, and counts the rest", () => {
		const files = Array.from({ length: 22 }, (_, at) => ({
			path: at === 0 ? "a\nb.txt" : `f${at}.txt`,
			kind: "changed" as const,
			lines: null,
		}))
		const words = putBackWords({ files, more: 3 })
		assert.include(words, "These changed: a?b.txt, f1.txt")
		assert.include(words, "f19.txt and 5 more.")
		assert.notInclude(words, "\n")
	})
})
