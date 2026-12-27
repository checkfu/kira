import { NOT_CONNECTED } from "./offlineMachine.ts"
import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import type { FilesTold, FilesWant } from "@kira/board/MachineWords"
import { person } from "@kira/board/Values"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { LandAnswer } from "../src/Relay.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// The files of a session on a person's machine, as its page asks for them. The machine is not here:
// what it would answer is given, and what it was asked is kept. What it may read is the connector's to
// hold to, and tested there (apps/connector/test/SessionFiles.test.ts).

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"b".repeat(32)}`
const ID = "code_files"

const setUp = (answer: LandAnswer<FilesTold>, placed = true) => {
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
	if (placed) {
		board.code.placed(ID, "t1", person(ADA, 4), "k2")
	}
	const asked: Array<FilesWant> = []
	const poked: Array<string> = []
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
			online: () => Effect.succeed(true),
			poke: (machine) => Effect.sync(() => void poked.push(machine)),
			files: (_machine, _session, want) =>
				Effect.sync(() => {
					asked.push(want)
					return answer
				}),
		},
	)
	const ask = (
		rest: string,
		as = ADA,
		body?: unknown,
		headers: Readonly<Record<string, string>> = {},
	) => {
		const path = `/api/code/sessions/${ID}/files${rest}`
		const method = body === undefined ? "GET" : "POST"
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
	return { asked, ask, board, poked }
}

const TEXT = { _tag: "Text", path: "/src/a.ts", size: 3, text: "one" } as const

describe("the files of a session on a machine", () => {
	it.effect("are asked of its machine for its owner, and answered as a hosted session's are", () =>
		Effect.gen(function* () {
			const { ask, asked } = setUp({ _tag: "Answered", outcome: { _tag: "File", read: TEXT } })
			assert.deepStrictEqual(yield* ask("/content?path=/src/a.ts"), {
				status: 200,
				said: JSON.stringify(TEXT),
			})
			yield* ask("")
			yield* ask("?path=/src&page=200")
			yield* ask("/search?query=one")
			assert.deepStrictEqual(asked, [
				{ _tag: "File", path: "/src/a.ts" },
				{ _tag: "Folder", path: "/", page: null },
				{ _tag: "Folder", path: "/src", page: "200" },
				{ _tag: "Find", query: "one" },
			])
		}),
	)

	it.effect("are nobody else's, and a machine is not asked for what is refused", () =>
		Effect.gen(function* () {
			const { ask, asked } = setUp({ _tag: "Offline" })
			const refused = yield* ask("", BEN)
			assert.strictEqual(refused.status, 403)
			assert.include(refused.said, "Only the person whose session and machine this is")
			assert.strictEqual((yield* ask("/content")).status, 400)
			assert.strictEqual((yield* ask("/search?query=a%0Ab")).status, 400)
			assert.include((yield* ask("/content?path=/.env")).said, "Hidden")
			assert.deepStrictEqual(asked, [])
			const early = setUp({ _tag: "Offline" }, false)
			assert.include((yield* early.ask("")).said, "Its agent has not started yet")
		}),
	)

	it.effect("say why they can't be read", () =>
		Effect.gen(function* () {
			const why = (answer: LandAnswer<FilesTold>) => setUp(answer).ask("")
			assert.include((yield* why({ _tag: "Offline" })).said, "not connected")
			assert.include((yield* why({ _tag: "Outdated" })).said, "Update the connector")
			assert.include((yield* why({ _tag: "Unanswered" })).said, "did not answer")
			assert.deepStrictEqual(
				yield* why({ _tag: "Answered", outcome: { _tag: "Not", why: "That is outside." } }),
				{ status: 409, said: JSON.stringify({ _tag: "CodeConflict", error: "That is outside." }) },
			)
		}),
	)

	const CHANGE = { path: "/src/a.ts", was: "a".repeat(64), text: "two" }

	it.effect("are written for its owner, who hears what is there where they changed", () =>
		Effect.gen(function* () {
			const saved = { _tag: "Saved", version: "b".repeat(64) } as const
			const { ask, asked, poked } = setUp({
				_tag: "Answered",
				outcome: { _tag: "Write", saved },
			})
			assert.deepStrictEqual(yield* ask("/content", ADA, CHANGE), {
				status: 200,
				said: JSON.stringify(saved),
			})
			assert.deepStrictEqual(asked, [{ _tag: "Write", ...CHANGE }])
			assert.deepStrictEqual(poked, [MINI])
			const changed = { _tag: "Changed", read: TEXT } as const
			const met = setUp({ _tag: "Answered", outcome: { _tag: "Write", saved: changed } })
			assert.strictEqual((yield* met.ask("/content", ADA, CHANGE)).said, JSON.stringify(changed))
			assert.deepStrictEqual(met.poked, [])
		}),
	)

	it.effect("are written for nobody else, for no agent, and not once the session is over", () =>
		Effect.gen(function* () {
			const { ask, asked, board } = setUp({ _tag: "Offline" })
			assert.strictEqual((yield* ask("/content", BEN, CHANGE)).status, 403)
			const agent = yield* ask("/content", ADA, CHANGE, { [AGENT_HEADER]: "some app" })
			assert.strictEqual(agent.status, 403)
			assert.strictEqual((yield* ask("/content", ADA, { ...CHANGE, was: "x" })).status, 400)
			assert.include((yield* ask("/content", ADA, { ...CHANGE, path: "/.env" })).said, "secret")
			board.code.told(ID, "ended", person(ADA, 5), 5)
			assert.include((yield* ask("/content", ADA, CHANGE)).said, "has ended")
			assert.deepStrictEqual(asked, [])
			const old = setUp({ _tag: "Outdated" })
			assert.include((yield* old.ask("/content", ADA, CHANGE)).said, "Update the connector")
			const lost = setUp({ _tag: "Unanswered" })
			assert.include((yield* lost.ask("/content", ADA, CHANGE)).said, "may be saved all the same")
		}),
	)
})
