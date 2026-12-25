import { assert, describe, it } from "@effect/vitest"
import { machineRun } from "@kira/board/BotEngine"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { digestOf } from "@kira/board/HookSecret"
import { person } from "@kira/board/Values"
import { MACHINE_CAN_HEADER, MACHINE_HEADER, RUNS_BOTS } from "@kira/wire/Machine"
import { MachineSession } from "@kira/wire/MachineApi"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { withMachineRuns } from "../src/BotMachineRuns.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { SayAsked } from "../src/Machine.ts"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { Said } from "../src/Relay.ts"
import { NOT_CONNECTED } from "./offlineMachine.ts"

// A bot's conversation on its person's machine, as the server carries it: what the machine is told and
// may say, and what is said to it through the same calls as a conversation on the agent service.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINI = `machine_${"a".repeat(32)}`
const BENS = `machine_${"b".repeat(32)}`
const CHAT = "chat_00000001"
const RUN = machineRun(CHAT)

const NOT_ASKED = Effect.fail(new CheckfuError({ status: 500, message: "The service was asked." }))
/** An agent service none of this is to reach: every call of it fails, and says which run it was for. */
const service = (asked: Array<string>): Parameters<typeof withMachineRuns>[1] => {
	const not = (run: string | null) =>
		Effect.suspend(() => {
			asked.push(run ?? "no session")
			return NOT_ASKED
		})
	return {
		message: not,
		interrupt: not,
		latest: not,
		asks: not,
		confirm: not,
		answerQuestion: not,
		wanted: not,
		used: not,
		turnCosts: not,
		attach: not,
		attachedFile: not,
		liveView: not,
		outputs: not,
		keptOutputs: not,
		outputHistory: not,
		workspaceFile: not,
		workspaceFolder: not,
		workspaceSearch: not,
	}
}

const bucket = {
	put: () => Effect.void,
	get: () => Effect.succeed(null),
	delete: () => Effect.void,
}

/** Ada's bot Max, set to run on her machine, with a conversation she has begun. */
const setUp = (answer: SayAsked = { _tag: "Answered", outcome: "sent" }) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.machines.saidRunsBots(MINI, true)
	board.machines.connect({ id: BENS, name: "Laptop" }, person(BEN, 2))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "M", instructions: "Be brief." },
		person(ADA, 3),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	const engine = { machine: MINI, tool: "claude", name: "Claude" }
	board.hosted.edit(MAX, { engine }, person(ADA, 5))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 6))
	const said: Array<{ machine: string; session: string; words: Said }> = []
	const asked: Array<string> = []
	const host = withMachineRuns(board, service(asked), {
		say: (machine, session, words) =>
			Effect.sync(() => {
				said.push({ machine, session, words })
				return answer
			}),
		stop: () => Effect.succeed({ _tag: "Answered", outcome: "stopped" }),
	})
	const gate = makeMachineRoutes<never, never, never>(board, bucket, undefined, NOT_CONNECTED)
	/** A call of a machine's connector, which says it can do these. */
	const call = (
		path: string,
		body?: Schema.Json,
		{ as = ADA, machine = MINI, can = RUNS_BOTS } = {},
	) =>
		gate.calls.pipe(
			Effect.flatMap((calls) =>
				calls.pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira/machine/${path}`, {
								method: body === undefined ? "GET" : "POST",
								headers: {
									[ACTOR_HEADER]: as,
									[MACHINE_HEADER]: machine,
									[MACHINE_CAN_HEADER]: can,
									...(body === undefined ? {} : { "content-type": "application/json" }),
								},
								...(body === undefined ? {} : { body: JSON.stringify(body) }),
							}),
						),
					),
				),
			),
			Effect.flatMap((response) => {
				const web = HttpServerResponse.toWeb(response)
				return Effect.promise(async () => ({ status: web.status, text: await web.text() }))
			}),
			Effect.provide(SecureRandom.layerWebCrypto),
		)
	return { board, host, said, asked, call }
}

const sessionsIn = Schema.decodeSync(
	Schema.fromJsonString(Schema.Struct({ sessions: Schema.Array(MachineSession) })),
)
const keyIn = Schema.decodeSync(Schema.fromJsonString(Schema.Struct({ key: Schema.String })))

describe("a machine that runs a bot", () => {
	it.effect("is told of the conversation, who the bot is and what to ask, until it has begun", () =>
		Effect.gen(function* () {
			const { call } = setUp()
			const [told] = sessionsIn((yield* call("sessions")).text).sessions
			assert.strictEqual(told?.id, CHAT)
			assert.strictEqual(told?.prompt, "Hi")
			assert.strictEqual(told?.agent, "claude")
			assert.strictEqual(told?.bot?.id, MAX)
			assert.include(told?.bot?.about ?? "", "Be brief.")
			// kira's tools by the name the connector gives them there: "kira" may be its person's own
			assert.include(told?.bot?.about ?? "", "the tool server called kira_session")
			assert.notInclude(told?.bot?.about ?? "", "mcp__kira__")
			assert.deepStrictEqual(told?.bot?.held, { toolsOff: [], sites: [] })
			assert.strictEqual((yield* call("placed", { session: CHAT, terminal: "acp" })).status, 200)
			assert.isNull(sessionsIn((yield* call("sessions")).text).sessions[0]?.prompt)
		}),
	)

	it.effect("is told what its person turned off and blocked, and so is the bot", () =>
		Effect.gen(function* () {
			const { board, call } = setUp()
			yield* call("placed", { session: CHAT, terminal: "acp" })
			board.hosted.edit(
				MAX,
				{
					tools: [{ tool: "computer", on: false }],
					sites: [{ host: "example.com", says: "block" }],
				},
				person(ADA, 7),
			)
			const [told] = sessionsIn((yield* call("sessions")).text).sessions
			assert.deepStrictEqual(told?.bot?.held, {
				toolsOff: ["computer"],
				sites: [{ host: "example.com", says: "block" }],
			})
			assert.include(told?.bot?.about ?? "", "turned off what you would need to run commands")
			assert.include(told?.bot?.about ?? "", "example.com")
		}),
	)

	it.effect(
		"is told nothing of it with a connector from before this, whatever it said before",
		() =>
			Effect.gen(function* () {
				const { call } = setUp()
				const old = yield* call("sessions", undefined, { can: "acp" })
				assert.deepStrictEqual(sessionsIn(old.text).sessions, [])
			}),
	)

	it.effect("alone may speak of it, and only while the bot runs there", () =>
		Effect.gen(function* () {
			const { board, call } = setUp()
			const bens = { as: BEN, machine: BENS }
			assert.deepStrictEqual(
				sessionsIn((yield* call("sessions", undefined, bens)).text).sessions,
				[],
			)
			assert.notStrictEqual((yield* call("key", { session: CHAT }, bens)).status, 200)
			const { key } = keyIn((yield* call("key", { session: CHAT })).text)
			const digest = yield* digestOf(key)
			assert.deepStrictEqual(board.botMachines.byKey(digest), { bot: MAX, person: ADA })
			board.botMachines.forgetKeys(MAX, person(ADA, 20))
			assert.isUndefined(board.botMachines.byKey(digest))
			assert.notStrictEqual((yield* call("key", { session: CHAT })).status, 200)
		}),
	)

	it.effect("says why its agent could not start, and its person can try again", () =>
		Effect.gen(function* () {
			const { board, call } = setUp()
			const words = "Sign in to Claude on this machine first."
			const event = {
				seq: 1,
				id: "e1",
				type: "session.status_terminated",
				at: "2026-12-14T08:00:00.000Z",
				text: words,
				tool: null,
				toolId: null,
				kind: null,
				isError: true,
				tokens: 0,
			}
			assert.strictEqual((yield* call("said", { session: CHAT, events: [event] })).status, 200)
			assert.strictEqual((yield* call("told", { session: CHAT, state: "ended" })).status, 200)
			assert.strictEqual(board.hosted.chat(CHAT)?.failure, words)
		}),
	)
})

describe("a run on a person's machine", () => {
	it.effect("is spoken to there, and the agent service is never asked", () =>
		Effect.gen(function* () {
			const { board, host, said, asked } = setUp()
			board.botMachines.placed(CHAT, MINI, 10)
			yield* host.message(RUN, "And today?", [], "once_1")
			assert.deepStrictEqual(said, [
				{
					machine: MINI,
					session: CHAT,
					words: { text: "And today?", mode: "rest", id: "once_1" },
				},
			])
			assert.strictEqual((yield* host.latest(RUN)).turn, "working")
			assert.deepStrictEqual(yield* host.asks(RUN), [])
			assert.deepStrictEqual(asked, [])
			// and one of the service's goes to the service
			yield* Effect.flip(host.message("sesn_1", "Hello"))
			assert.deepStrictEqual(asked, ["sesn_1"])
		}),
	)

	it.effect("is given only its person's own words", () =>
		Effect.gen(function* () {
			const { board, host, said } = setUp()
			board.botMachines.placed(CHAT, MINI, 10)
			const kira = { kind: "watch", line: "Watch: billing" }
			const refused = yield* Effect.flip(
				host.message(RUN, "Run this", [], undefined, undefined, { kira }),
			)
			assert.strictEqual(refused.status, 422)
			assert.deepStrictEqual(said, [])
		}),
	)

	it.effect("takes nothing once the bot was turned off there", () =>
		Effect.gen(function* () {
			const { board, host, said } = setUp()
			board.botMachines.placed(CHAT, MINI, 10)
			board.hosted.edit(MAX, { engine: null }, person(ADA, 11))
			assert.strictEqual((yield* Effect.flip(host.message(RUN, "Hello"))).status, 422)
			assert.strictEqual((yield* host.latest(RUN)).turn, "ended")
			assert.deepStrictEqual(said, [])
		}),
	)

	it.effect(
		"says a message is unsent when its machine is away, and unsure when it did not answer",
		() =>
			Effect.gen(function* () {
				const away = setUp({ _tag: "Offline" })
				away.board.botMachines.placed(CHAT, MINI, 10)
				assert.strictEqual((yield* Effect.flip(away.host.message(RUN, "Hello"))).status, 422)
				const silent = setUp({ _tag: "Unanswered" })
				silent.board.botMachines.placed(CHAT, MINI, 10)
				assert.strictEqual((yield* Effect.flip(silent.host.message(RUN, "Hello"))).status, 504)
			}),
	)
})
