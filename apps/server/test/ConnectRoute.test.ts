import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { DatabaseSync } from "node:sqlite"
import { CONNECT_PATH, makeConnectRoute } from "../src/ConnectRoute.ts"

const ADA = "ada@example.com"
const EVE = "eve@example.com"
const APP = `agent_${"a".repeat(32)}`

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

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	/** The door's worker asks to connect an app; `as` is who it says allowed it. */
	const ask = (body: unknown, as?: string) =>
		makeConnectRoute(board).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`https://kira.internal${CONNECT_PATH}`, {
						method: "POST",
						headers: as === undefined ? {} : { [ACTOR_HEADER]: as },
						body: JSON.stringify(body),
					}),
				),
			),
		)
	return { board, ask }
}

describe("connecting an app a person allowed", () => {
	it.effect("connects it for that person, with what they chose", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			const answer = yield* ask({ agent: APP, client: "Claude", mayWrite: false }, ADA)
			assert.strictEqual(answer.status, 200)
			const [agent] = board.agents.of(ADA)
			assert.deepStrictEqual(
				[agent?.id, agent?.client, agent?.connected, agent?.mayWrite, agent?.trusted],
				[APP, "Claude", true, false, false],
			)
			assert.isTrue(board.agents.signedIn(ADA, APP))
		}),
	)

	it.effect("refuses with nobody named, and for someone who is not a member", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			assert.strictEqual((yield* ask({ agent: APP, client: "Claude" })).status, 403)
			assert.strictEqual((yield* ask({ agent: APP, client: "Claude" }, EVE)).status, 403)
			assert.deepStrictEqual(board.agents.of(ADA), [])
			assert.deepStrictEqual(board.agents.of(EVE), [])
		}),
	)

	it.effect("refuses a body that is not a connect request, and an id of the wrong shape", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			assert.strictEqual((yield* ask({ client: "Claude" }, ADA)).status, 403)
			assert.strictEqual((yield* ask({ agent: "anything", client: "Claude" }, ADA)).status, 403)
			assert.deepStrictEqual(board.agents.of(ADA), [])
		}),
	)

	it.effect("does not hand one person's app to another", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			board.people.invite(EVE, person(ADA, 2))
			board.people.join(EVE, "Eve", person(EVE, 3))
			assert.strictEqual((yield* ask({ agent: APP, client: "Claude" }, ADA)).status, 200)
			assert.strictEqual((yield* ask({ agent: APP, client: "Claude" }, EVE)).status, 403)
			assert.deepStrictEqual(board.agents.of(EVE), [])
			assert.isFalse(board.agents.signedIn(EVE, APP))
		}),
	)
})
