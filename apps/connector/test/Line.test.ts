import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { makeMachineRoutes } from "@kira/server/MachineRoutes"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import { DatabaseSync } from "node:sqlite"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { kiraOf } from "../src/Line.ts"

/**
 * The machine's client for Kira against what really answers it: the
 * server's handlers over a board in memory, with a stand-in for the door
 * that checks the token and names the machine and its person.
 */

const ADA = "ada@example.com"
const MINI = `machine_${"a".repeat(32)}`
const TOKEN = "a-token-for-a-test"
const DOOR = "http://door.test"
const KEPT = { door: DOOR, client: "c", access: TOKEN, refresh: null, expires: 0 }
/** A sign-in whose token is always the same. */
const holding = (access: string) => ({ door: DOOR, current: Effect.succeed({ ...KEPT, access }) })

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

const setUp = Effect.gen(function* () {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	/** What the bucket holds, by key. */
	const kept = new Map<string, string | Uint8Array>()
	const calls = yield* makeMachineRoutes<never, never, never>(board, {
		put: (key, text) => Effect.sync(() => void kept.set(key, text)),
		get: () => Effect.succeed(null),
		delete: () => Effect.void,
	}).calls
	const run = Effect.runPromiseWith(yield* Effect.context<never>())
	/** Every request the client made, as the door saw it. */
	const seen: Array<string> = []
	const door: typeof globalThis.fetch = async (input, init) => {
		const asked = new Request(input, init)
		seen.push(`${asked.method} ${new URL(asked.url).pathname}${new URL(asked.url).search}`)
		if (asked.headers.get("authorization") !== `Bearer ${TOKEN}`) {
			// the door's own words for a sign-in that has ended: not the API's
			return new Response("invalid_token", { status: 401 })
		}
		const passed = new Request(asked, {
			headers: {
				...Object.fromEntries(asked.headers),
				[ACTOR_HEADER]: ADA,
				[MACHINE_HEADER]: MINI,
			},
		})
		return HttpServerResponse.toWeb(
			await run(
				Effect.scoped(
					Effect.provideService(
						calls,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(passed),
					),
				),
			),
		)
	}
	const http = Layer.provide(FetchHttpClient.layer, Layer.succeed(FetchHttpClient.Fetch, door))
	return { board, sql, seen, http, kept }
})

describe("the machine's client for Kira", () => {
	it.effect("reads its sessions, says where one started and how it stands", () =>
		Effect.gen(function* () {
			const { board, seen, http } = yield* setUp
			const kira = kiraOf(holding(TOKEN), http)
			assert.deepStrictEqual(yield* kira.sessions, [])
			board.projects.create({ id: "p1", title: "Billing" }, person(ADA, 3), "p1")
			board.code.start(
				{
					id: "s1",
					title: "Fix login",
					machine: MINI,
					harness: "claude-code",
					prompt: "Fix it",
					project: "p1",
				},
				person(ADA, 4),
				"k1",
			)
			assert.deepStrictEqual(yield* kira.sessions, [
				{
					id: "s1",
					title: "Fix login",
					harness: "claude-code",
					terminal: null,
					state: null,
					prompt: "Fix it",
					project: { id: "p1", title: "Billing" },
					ending: false,
					terminals: [],
					run: null,
					setup: { plan: { script: null, copy: null }, state: null, answer: null },
				},
			])
			yield* kira.placed("s1", "t7")
			yield* kira.told("s1", "waiting")
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "Terminal",
				terminal: "t7",
				standing: "waiting",
			})
			assert.deepStrictEqual(yield* kira.projects("billing"), [{ id: "p1", title: "Billing" }])
			// the same paths, methods and query a machine has always used
			assert.deepStrictEqual(seen, [
				"GET /machine/sessions",
				"GET /machine/sessions",
				"POST /machine/placed",
				"POST /machine/told",
				"GET /machine/projects?name=billing",
			])
		}),
	)

	it.effect("reads a session that says more than this connector knows", () =>
		Effect.gen(function* () {
			const session = {
				id: "s1",
				title: "Fix login",
				harness: "codex",
				terminal: null,
				state: null,
				prompt: null,
				project: null,
			}
			const newer = Layer.provide(
				FetchHttpClient.layer,
				Layer.succeed(FetchHttpClient.Fetch, () =>
					Promise.resolve(Response.json({ sessions: [{ ...session, later: { of: "a kind" } }] })),
				),
			)
			assert.deepStrictEqual(yield* kiraOf(holding(TOKEN), newer).sessions, [session])
		}),
	)

	it.effect("says its setup waits for its owner, who is told", () =>
		Effect.gen(function* () {
			const { board, sql, http } = yield* setUp
			const kira = kiraOf(holding(TOKEN), http)
			yield* kira.sessions
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "codex" },
				person(ADA, 4),
				"k1",
			)
			yield* kira.setup("s1", { _tag: "Asks" })
			yield* kira.setup("s1", { _tag: "Asks" })
			assert.strictEqual(board.code.get("s1")?.setupWaits, "asks")
			// told once, from the notice's rows
			assert.deepStrictEqual(toldTo(sql, ADA, "code_session"), [
				"Needs you: allow its project's setup on A machine, or start without it.",
			])
		}),
	)

	it.effect("says why a session could not start", () =>
		Effect.gen(function* () {
			const { board, http } = yield* setUp
			const kira = kiraOf(holding(TOKEN), http)
			yield* kira.sessions
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "codex" },
				person(ADA, 4),
				"k1",
			)
			yield* kira.told("s1", "ended", "folder_missing")
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "NotStarted",
				why: "folder_missing",
			})
		}),
	)

	it.effect("sends what a session's terminal showed, as text, on a path of its own", () =>
		Effect.gen(function* () {
			const { board, seen, http, kept } = yield* setUp
			const kira = kiraOf(holding(TOKEN), http)
			yield* kira.sessions
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "codex" },
				person(ADA, 4),
				"k1",
			)
			const text = "$ bun test\n12 pass é\n"
			yield* kira.shown("s1", text)
			assert.deepStrictEqual([...kept], [["terminals/s1", text]])
			assert.strictEqual(board.code.shown("s1")?.size, text.length + 1)
			assert.strictEqual(seen.at(-1), "POST /machine/shown")
			// refused by its status, as the bridge reads it: not this machine's, then too much
			assert.strictEqual((yield* Effect.flip(kira.shown("none", text))).status, 403)
			assert.strictEqual((yield* Effect.flip(kira.shown("s1", ""))).status, 400)
		}),
	)

	it.effect("tells a refusal by its status and Kira's sentence", () =>
		Effect.gen(function* () {
			const { http } = yield* setUp
			const kira = kiraOf(holding(TOKEN), http)
			yield* kira.sessions
			assert.deepStrictEqual(yield* Effect.flip(kira.told("none", "idle")), {
				_tag: "KiraError",
				message: "Kira answered 403: That session is not on this machine.",
				status: 403,
			})
		}),
	)

	it.effect(
		"knows a sign-in that has ended by the door's 401, whatever the door says with it",
		() =>
			Effect.gen(function* () {
				const { http } = yield* setUp
				const failed = yield* Effect.flip(kiraOf(holding("stale"), http).sessions)
				assert.strictEqual(failed.status, 401)
			}),
	)
})
