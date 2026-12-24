import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { CONNECT_PATH, makeConnectRoute } from "../src/ConnectRoute.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const EVE = "eve@example.com"
const APP = `agent_${"a".repeat(32)}`

/** What a person chose on the consent page. */
const CHOSE = { mayWrite: true, trusted: true }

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
	it.effect("reads a door from before, which named the bot's id `agent`", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			const answer = yield* ask({ agent: APP, client: "Claude", ...CHOSE }, ADA)
			assert.strictEqual(answer.status, 200)
			assert.strictEqual(board.bots.of(ADA)[0]?.id, APP)
		}),
	)

	it.effect("refuses a request that names no bot", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			const answer = yield* ask({ client: "Claude", ...CHOSE }, ADA)
			assert.strictEqual(answer.status, 403)
			assert.strictEqual(board.bots.of(ADA).length, 0)
		}),
	)

	it.effect("connects it for that person, with what they chose", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			const answer = yield* ask({ bot: APP, client: "Claude", ...CHOSE, mayWrite: false }, ADA)
			assert.strictEqual(answer.status, 200)
			const [bot] = board.bots.of(ADA)
			assert.deepStrictEqual(
				[bot?.id, bot?.client, bot?.connected, bot?.mayWrite, bot?.trusted],
				[APP, "Claude", true, false, true],
			)
			assert.isTrue(board.bots.signedIn(ADA, APP))
		}),
	)

	it.effect(
		"connects nothing when it isn't said what they chose, and trusts only when they did",
		() =>
			Effect.gen(function* () {
				const { board, ask } = setUp()
				for (const chose of [{}, { mayWrite: true }, { trusted: true }]) {
					assert.strictEqual(
						(yield* ask({ bot: APP, client: "Claude", ...chose }, ADA)).status,
						403,
					)
				}
				assert.deepStrictEqual(board.bots.of(ADA), [])
				yield* ask({ bot: APP, client: "Claude", ...CHOSE, trusted: false }, ADA)
				assert.isFalse(board.bots.of(ADA)[0]?.trusted)
			}),
	)

	it.effect("refuses with nobody named, and for someone who is not a member", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			assert.strictEqual((yield* ask({ bot: APP, client: "Claude", ...CHOSE })).status, 403)
			assert.strictEqual((yield* ask({ bot: APP, client: "Claude", ...CHOSE }, EVE)).status, 403)
			assert.deepStrictEqual(board.bots.of(ADA), [])
			assert.deepStrictEqual(board.bots.of(EVE), [])
		}),
	)

	it.effect("refuses a body that is not a connect request, and an id of the wrong shape", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			assert.strictEqual((yield* ask({ client: "Claude", ...CHOSE }, ADA)).status, 403)
			assert.strictEqual(
				(yield* ask({ bot: "anything", client: "Claude", ...CHOSE }, ADA)).status,
				403,
			)
			assert.deepStrictEqual(board.bots.of(ADA), [])
		}),
	)

	it.effect("does not hand one person's app to another", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			board.people.invite(EVE, person(ADA, 2))
			board.people.join(EVE, "Eve", person(EVE, 3))
			assert.strictEqual((yield* ask({ bot: APP, client: "Claude", ...CHOSE }, ADA)).status, 200)
			assert.strictEqual((yield* ask({ bot: APP, client: "Claude", ...CHOSE }, EVE)).status, 403)
			assert.deepStrictEqual(board.bots.of(EVE), [])
			assert.isFalse(board.bots.signedIn(EVE, APP))
		}),
	)
})
