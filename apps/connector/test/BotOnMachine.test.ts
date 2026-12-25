import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { machineRun } from "@kira/board/BotEngine"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { rows } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import type * as Cause from "effect/Cause"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, vi } from "vitest"
import { withMachineRuns } from "../../server/src/BotMachineRuns.ts"
import type { SayAsked } from "../../server/src/Machine.ts"
import { makeMachineRoutes } from "../../server/src/MachineRoutes.ts"
import { makeRelay } from "../../server/src/Relay.ts"
import type { MachineLine } from "../../server/src/Relay.ts"
import { service } from "../../server/test/noAgentService.ts"
import { NOT_CONNECTED } from "../../server/test/offlineMachine.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBridge } from "../src/Bridge.ts"
import { kiraOf } from "../src/Line.ts"
import { agentsOf, fakePictures, until } from "./fakeBridge.ts"

// A bot's run on its person's own machine, whole: kira's board, the calls and the line of its server,
// this connector, and a real process that stands in for the coding tool. What is not here is the
// network between the two, the door that says who calls, and a real coding tool.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINI = `machine_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const RUN = machineRun(CHAT)
const DOOR = "https://kira.example"
const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))

let root = ""
afterEach(() => {
	vi.unstubAllEnvs()
	rmSync(root, { recursive: true, force: true })
})

/** Ada's bot Max, set to run on her machine, with a conversation she has begun and nothing connected yet. */
const setUp = () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "kira-bot-on-machine-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.machines.saidRunsBots(MINI, true)
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "M", instructions: "Be brief." },
		person(ADA, 3),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	const engine = { machine: MINI, tool: "fake", name: "Fake" }
	board.hosted.edit(MAX, { engine }, person(ADA, 5))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Which day is it?" }, person(ADA, 6))

	let line: MachineLine | undefined
	const relay = makeRelay({ machine: () => line, pages: () => [] }, 0)
	const reachedService: Array<string> = []
	const host = withMachineRuns(board, service(reachedService), {
		say: (_, session, said, toBot) =>
			Effect.callback<SayAsked>((resume) =>
				Effect.sync(relay.askSay(session, said, (answer) => resume(Effect.succeed(answer)), toBot)),
			),
		stop: () => Effect.die("nobody stops it here"),
	})

	const { calls } = makeMachineRoutes<never, never, never>(
		board,
		{ put: () => Effect.void, get: () => Effect.succeed(null), delete: () => Effect.void },
		undefined,
		NOT_CONNECTED,
	)
	/** kira's server as the connector reaches it, with what the door adds to a call it lets through. */
	const http = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.gen(function* () {
				const sent = yield* HttpClientRequest.toWeb(request)
				const headers = new Headers(sent.headers)
				headers.set(ACTOR_HEADER, ADA)
				headers.set(MACHINE_HEADER, MINI)
				const response = yield* Effect.flatten(calls).pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(new Request(sent, { headers })),
					),
				)
				return HttpClientResponse.fromWeb(request, HttpServerResponse.toWeb(response))
			}).pipe(Effect.scoped, Effect.provide(SecureRandom.layerWebCrypto), Effect.orDie),
		),
	)

	const prompts = join(root, "prompts")
	const command = `FAKE_ACP_MODE=load-works FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 FAKE_ACP_PROMPTS=${prompts} bun ${FAKE}`
	/** Starts the connector over what the one before it kept here, with its line up; answers how to stop it. */
	const connector = Effect.gen(function* () {
		const life = yield* Scope.make()
		yield* Effect.addFinalizer(() => Scope.close(life, Exit.void))
		yield* Effect.gen(function* () {
			const signedIn = {
				door: DOOR,
				current: Effect.succeed({
					door: DOOR,
					client: "test",
					access: "made-up",
					refresh: null,
					expires: Number.MAX_SAFE_INTEGER,
				}),
			}
			const bridge = yield* makeBridge(kiraOf(signedIn, http), {
				cwd: root,
				door: DOOR,
				arranging: agentsOf(() => [{ id: "fake", name: "Fake", command }]),
				pictures: fakePictures(),
			})
			const incoming = yield* Queue.unbounded<string | Uint8Array, Cause.Done>()
			let can: ReadonlyArray<string> = []
			line = {
				send: (message) => void Queue.offerUnsafe(incoming, message),
				close: () => {},
				pinged: null,
				get can() {
					return can
				},
				saidCan: (said) => {
					can = said
				},
			}
			yield* Effect.forkScoped(
				bridge.over({
					incoming: Stream.fromQueue(incoming),
					send: (message) => Effect.sync(() => relay.machineSaid(message)),
				}),
			)
		}).pipe(Effect.provideService(Scope.Scope, life))
		return {
			stop: Effect.suspend(() => {
				line = undefined
				return Scope.close(life, Exit.void)
			}),
		}
	})

	/** The words its agent was given, a turn each. */
	const given = (): ReadonlyArray<string> =>
		existsSync(prompts) ? readFileSync(prompts, "utf8").trim().split("\n") : []
	/** What its agent ran, a line each. */
	const ran = (): string => {
		const at = join(root, "config", "bots", MAX, "ran")
		return existsSync(at) ? readFileSync(at, "utf8") : ""
	}
	/** What its page shows that somebody said. */
	const talk = () =>
		rows(
			sql,
			Schema.Struct({ text: Schema.String }),
			"SELECT json_extract(payload, '$.text') AS text FROM session_events WHERE session = ? AND type IN ('user.message', 'agent.message') ORDER BY seq",
			CHAT,
		).map(({ text }) => text)
	return { board, host, connector, reachedService, given, ran, talk }
}

describe("a bot on its person's machine", () => {
	it.live(
		"asks its person before it runs something, also after the connector stopped in the middle, and runs it once",
		() =>
			Effect.gen(function* () {
				const { board, host, connector, reachedService, given, ran, talk } = setUp()
				const asks = () => board.botMachines.asks(CHAT)

				const { stop } = yield* connector
				yield* until(() => asks().length === 1, "the first ask")
				const [first] = yield* host.asks(RUN)
				assert.include(first?.input ?? "", "date +%A")

				// the connector stops while it waits: a yes given now goes nowhere, and is not kept for later
				yield* stop
				const away = yield* Effect.flip(host.confirm(RUN, first?.id ?? "", true, null))
				assert.include(away.message, "not connected")

				// started again, it says the turn was cut off, and the old question is no more
				yield* connector
				yield* until(() => board.botMachines.turn(CHAT).state === "idle", "rest after the restart")
				const cut = yield* host.latest(RUN)
				assert.strictEqual(cut.turn, "ready")
				assert.include(cut.cut ?? "", "started again")
				assert.deepStrictEqual(yield* host.asks(RUN), [])
				const late = yield* Effect.flip(host.confirm(RUN, first?.id ?? "", true, null))
				assert.include(late.message, "no longer waiting")
				assert.strictEqual(given().length, 1)
				assert.strictEqual(ran(), "")

				// told again, it asks again, and what it asked about runs on the yes and not before
				yield* host.message(RUN, "Look once more", [], "m2")
				yield* until(() => asks().length === 1, "the second ask")
				const [second] = yield* host.asks(RUN)
				assert.notStrictEqual(second?.id, first?.id)
				assert.strictEqual(ran(), "")
				yield* host.confirm(RUN, second?.id ?? "", true, null)
				yield* until(() => board.botMachines.turn(CHAT).state === "idle", "its answer")
				const done = yield* host.latest(RUN)
				assert.strictEqual(done.turn, "ready")
				assert.strictEqual(done.current, "It is Friday.")
				assert.isUndefined(done.cut)
				assert.strictEqual(ran(), "date +%A\n")

				// each message reached its agent once, and it was told whose bot it is
				const [one = "", two = "", ...more] = given()
				assert.include(one, "Be brief.")
				assert.include(one, "Which day is it?")
				assert.include(two, "Look once more")
				assert.notInclude(two, "Which day is it?")
				assert.deepStrictEqual(more, [])
				assert.deepStrictEqual(talk(), ["Which day is it?", "Look once more", "It is Friday."])
				assert.deepStrictEqual(reachedService, [])
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)
})
