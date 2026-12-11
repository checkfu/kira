import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { DatabaseSync } from "node:sqlite"
import { makeCodeRoutes } from "../src/CodeRoutes.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const SESSION = `code_${"a".repeat(32)}`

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

/** Ada's session with a run attached, Ben a member too, and a Checkfu that keeps what it was sent. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person("ada@example.com", 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.code.start(
		{ id: SESSION, title: "Go", prompt: "Build it", project: null, harness: "pi", model: "m" },
		person(ADA, 2),
		"k1",
	)
	const sent: Array<string> = []
	const routes = makeCodeRoutes(board, {
		models: () => Effect.succeed(["m"]),
		follow: () => Stream.empty,
		message: (run, text) => Effect.sync(() => void sent.push(`${run}: ${text}`)),
		interrupt: (run) => Effect.sync(() => void sent.push(`${run}: stop`)),
	})
	/** The status a route answers a caller with. */
	const ask = (who: string | null, method: string, path: string, body?: unknown) =>
		Option.match(routes(path.split("?")[0] ?? "", method), {
			onNone: () => Effect.succeed(0),
			onSome: (answer) =>
				Effect.map(
					Effect.provideService(
						answer,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}`, {
								method,
								headers: who === null ? {} : { [ACTOR_HEADER]: who },
								...(body === undefined ? {} : { body: JSON.stringify(body) }),
							}),
						),
					),
					(response) => response.status,
				),
		})
	return { board, sent, ask }
}

describe("Code's routes", () => {
	it.effect("are for members, and a session is its owner's alone", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			const feed = `/api/code/sessions/${SESSION}/feed`
			assert.deepStrictEqual(
				[
					yield* ask(null, "GET", "/api/code/models?harness=pi"),
					yield* ask("eve@example.com", "GET", "/api/code/models?harness=pi"),
					yield* ask(ADA, "GET", "/api/code/models?harness=pi"),
					yield* ask(ADA, "GET", "/api/code/models?harness=nope"),
					yield* ask(BEN, "GET", feed),
					yield* ask(ADA, "GET", feed),
					yield* ask(ADA, "GET", "/api/code/sessions/nope/feed"),
				],
				[401, 403, 200, 400, 404, 200, 0],
			)
		}),
	)

	it.effect("send to a run only once it has started", () =>
		Effect.gen(function* () {
			const { board, sent, ask } = setUp()
			const messages = `/api/code/sessions/${SESSION}/messages`
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "hello" }), 409)
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			assert.deepStrictEqual(
				[
					yield* ask(ADA, "POST", messages, { text: "hello" }),
					yield* ask(ADA, "POST", messages, { text: "" }),
					yield* ask(BEN, "POST", messages, { text: "mine now" }),
					yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/interrupt`),
				],
				[204, 400, 404, 204],
			)
			assert.deepStrictEqual(sent, ["cf_1: hello", "cf_1: stop"])
		}),
	)
})
