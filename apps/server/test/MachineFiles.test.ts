import { NOT_CONNECTED } from "./offlineMachine.ts"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { ACP_SESSIONS, MACHINE_CAN_HEADER, MACHINE_HEADER } from "@kira/wire/Machine"
import { MachineApi } from "@kira/wire/MachineApi"
import { assert, describe, it } from "@effect/vitest"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import { HttpApiClient } from "effect/http-api"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { FILES_OFFLINE, FILES_OUTDATED, makeMachineRoutes } from "../src/MachineRoutes.ts"
import { FILE_BYTES_MOST, FILE_NAME_HEADER } from "../src/UploadedFiles.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A file a person gives a session that is to begin on their own machine: kept in kira's bucket, told
// to that machine with the session, and fetched by it through the calls the connector makes.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const OTHER = `machine_${"b".repeat(32)}`
const NEW = `code_${"b".repeat(32)}`
const BYTES = Uint8Array.from([0, 255, 137, 80, 10, 13, 0])

const setUp = (oldest?: string) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.machines.saidAcp(MINI, true)
	board.machines.connect({ id: OTHER, name: "Laptop" }, person(ADA, 2))
	board.machines.saidAcp(OTHER, true)
	const kept = new Map<string, string | Uint8Array>()
	const line = { up: true, takes: true, full: false }
	/** what the machine routes were told of replies being written */
	const previewed: Array<string> = []
	const gate = makeMachineRoutes<string, never, never>(
		board,
		{
			put: (key, value) =>
				Effect.suspend(() =>
					line.full ? Effect.fail("the bucket is down") : Effect.sync(() => kept.set(key, value)),
				),
			get: (key) =>
				Effect.sync(() => {
					const value = kept.get(key)
					// in two pieces, as a bucket may send it
					return value === undefined || typeof value === "string"
						? null
						: { body: Stream.make(value.slice(0, 3), value.slice(3)) }
				}),
			delete: (keys) => Effect.sync(() => keys.forEach((key) => kept.delete(key))),
		},
		undefined,
		{
			...NOT_CONNECTED,
			online: () => Effect.sync(() => line.up),
			takesFiles: () => Effect.sync(() => line.up && line.takes),
		},
		undefined,
		undefined,
		{
			set: (session, id, text) => previewed.push(`set ${session} ${id} ${text}`),
			clear: (session, id) => previewed.push(`clear ${session} ${id}`),
			forget: (session) => previewed.push(`forget ${session}`),
		},
		oldest,
	)
	const give = (
		name: string,
		bytes: Uint8Array = BYTES,
		{ as = ADA, machine = MINI, agent = false } = {},
	) => {
		const path = `/api/code/machines/${machine}/uploads/${NEW}`
		return Option.getOrThrow(gate.act(path, "POST")).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method: "POST",
						headers: {
							[ACTOR_HEADER]: as,
							[FILE_NAME_HEADER]: encodeURIComponent(name),
							...(agent ? { [AGENT_HEADER]: `agent_${"c".repeat(32)}` } : {}),
						},
						body: new Blob([bytes.slice()]),
					}),
				),
			),
			Effect.provide(SecureRandom.layerWebCrypto),
			Effect.flatMap((response) => {
				const web = HttpServerResponse.toWeb(response)
				return Effect.promise(async () => ({ status: web.status, text: await web.text() }))
			}),
		)
	}
	/** The calls a machine makes, through the client the connector has. */
	const asMachine = (machine: string, can?: string) =>
		Effect.gen(function* () {
			const calls = yield* gate.calls
			const http = HttpClient.make((request, url) =>
				calls.pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(url, {
								method: request.method,
								// a call that carries a payload sends it as the client built it
								...(request.body._tag === "Uint8Array" ? { body: request.body.body.slice() } : {}),
								headers: {
									...(request.body._tag === "Uint8Array"
										? { "content-type": request.body.contentType }
										: {}),
									[ACTOR_HEADER]: ADA,
									[MACHINE_HEADER]: machine,
									...(can === undefined ? {} : { [MACHINE_CAN_HEADER]: can }),
								},
							}),
						),
					),
					Effect.map((response) =>
						HttpClientResponse.fromWeb(request, HttpServerResponse.toWeb(response)),
					),
					Effect.scoped,
				),
			)
			const client = yield* HttpApiClient.make(MachineApi, {
				baseUrl: "http://kira",
				transformClient: HttpClient.mapRequest(HttpClientRequest.acceptJson),
			}).pipe(Effect.provideService(HttpClient.HttpClient, http))
			return client.machine
		})
	const start = () =>
		board.code.start(
			{ id: NEW, title: "Read", prompt: "Read it", machine: MINI, harness: "acp" },
			person(ADA, 5),
			"k1",
		)
	return { board, kept, line, give, asMachine, start, previewed }
}

describe("the connector a machine runs", () => {
	it.effect("is kept as it says, and one from before it could say is the oldest there is", () =>
		Effect.gen(function* () {
			const { board, asMachine } = setUp()
			const version = () => board.machines.get(MINI, person(ADA, 9)).connector
			assert.isNull(version())
			yield* (yield* asMachine(MINI, ACP_SESSIONS)).sessions()
			assert.strictEqual(version(), "0.0.0")
			yield* (yield* asMachine(MINI, `${ACP_SESSIONS},connector=1.10.0`)).sessions()
			assert.strictEqual(version(), "1.10.0")
			assert.isTrue(board.machines.saidAcpOf(MINI))
		}),
	)

	it.effect("is refused, and told how to update, when it is older than kira takes", () =>
		Effect.gen(function* () {
			const { board, asMachine } = setUp("1.10.0")
			for (const said of [undefined, "connector=1.9.9", "connector=words"]) {
				const refused = yield* Effect.flip((yield* asMachine(MINI, said)).sessions())
				assert.strictEqual(refused._tag, "MachineTooOld")
				assert.include(refused.message + JSON.stringify(refused), "git pull")
			}
			yield* (yield* asMachine(MINI, "connector=1.10.0")).sessions()
			yield* (yield* asMachine(MINI, "connector=2.0.0")).sessions()
			// refused, it is still said on the Machines page
			yield* Effect.flip((yield* asMachine(OTHER, "connector=1.0.0")).sessions())
			assert.strictEqual(board.machines.get(OTHER, person(ADA, 9)).connector, "1.0.0")
		}),
	)
})

describe("a file for a session on a person's machine", () => {
	it.effect(
		"goes to that machine whole, with its cleaned name, until the session has started",
		() =>
			Effect.gen(function* () {
				const { board, give, asMachine, start } = setUp()
				assert.strictEqual((yield* give("../../spec.pdf")).status, 200)
				start()
				const mini = yield* asMachine(MINI)
				const told = (yield* mini.sessions()).sessions[0]?.files ?? []
				assert.deepStrictEqual(
					told.map(({ name }) => name),
					["spec.pdf"],
				)
				const file = told[0]?.id ?? ""
				assert.deepStrictEqual(yield* mini.file({ query: { session: NEW, file } }), BYTES)
				// another machine of the same person's, and a file that is not this session's
				const elsewhere = yield* Effect.flip(
					(yield* asMachine(OTHER)).file({ query: { session: NEW, file } }),
				)
				assert.strictEqual(elsewhere._tag, "MachineNotAllowed")
				const unknown = yield* Effect.flip(
					mini.file({ query: { session: NEW, file: "start/other/1" } }),
				)
				assert.strictEqual(unknown._tag, "MachineNotFound")
				board.code.placed(NEW, "t1", person(ADA, 6), "k2")
				assert.isUndefined((yield* mini.sessions()).sessions[0]?.files)
			}),
	)

	it.effect(
		"is refused in words where the machine would start without it, and nothing is kept",
		() =>
			Effect.gen(function* () {
				const { board, kept, line, give } = setUp()
				line.takes = false
				const old = yield* give("a.txt")
				assert.strictEqual(old.status, 409)
				assert.include(old.text, FILES_OUTDATED)
				line.up = false
				assert.include((yield* give("a.txt")).text, FILES_OFFLINE)
				Object.assign(line, { up: true, takes: true, full: true })
				assert.strictEqual((yield* give("a.txt")).status, 502)
				assert.strictEqual(kept.size, 0)
				assert.deepStrictEqual(board.code.heldFiles(NEW, ADA, "kira"), [])
			}),
	)

	it.effect("is its machine's owner's to give, by their own hand, and not past 20 MB", () =>
		Effect.gen(function* () {
			const { kept, give } = setUp()
			assert.strictEqual((yield* give("a.txt", BYTES, { agent: true })).status, 403)
			assert.isAbove((yield* give("a.txt", BYTES, { as: BEN })).status, 399)
			assert.strictEqual((yield* give("a.txt", new Uint8Array(FILE_BYTES_MOST + 1))).status, 413)
			assert.strictEqual((yield* give("a.txt", new Uint8Array())).status, 400)
			assert.strictEqual(kept.size, 0)
		}),
	)
})

describe("what a machine says it can do", () => {
	it.effect(
		"is read from every call it makes: agent sessions are started only where it says so",
		() =>
			Effect.gen(function* () {
				const { board, asMachine } = setUp()
				assert.isFalse(board.machines.saidAcpOf(MINI))
				// a call that says nothing changes nothing
				yield* (yield* asMachine(MINI)).sessions()
				assert.isFalse(board.machines.saidAcpOf(MINI))
				yield* (yield* asMachine(MINI, `other,${ACP_SESSIONS}`)).sessions()
				assert.isTrue(board.machines.saidAcpOf(MINI))
				yield* (yield* asMachine(MINI)).sessions()
				assert.isTrue(board.machines.saidAcpOf(MINI))
				yield* (yield* asMachine(MINI, "other")).sessions()
				assert.isFalse(board.machines.saidAcpOf(MINI))
			}),
	)
})

describe("a reply being written on a machine", () => {
	it.effect(
		"is kept by session and event for the live page, and goes when its words are said",
		() =>
			Effect.gen(function* () {
				const { board, asMachine, start, previewed } = setUp()
				start()
				const mini = yield* asMachine(MINI)
				yield* mini.preview({ payload: { session: NEW, id: "e1", text: "Wor" } })
				yield* mini.said({
					payload: {
						session: NEW,
						events: [
							{
								seq: 1,
								id: "e1",
								type: "agent.message",
								at: "t",
								text: "Words",
								tool: null,
								toolId: null,
								kind: null,
								isError: false,
								tokens: 0,
							},
						],
					},
				})
				yield* mini.previewClear({ payload: { session: NEW, id: "e2" } })
				assert.deepStrictEqual(previewed, [
					`set ${NEW} e1 Wor`,
					`clear ${NEW} e1`,
					`clear ${NEW} e2`,
				])
				assert.strictEqual(board.code.eventsOf(NEW, 0).length, 1)
			}),
	)
})
