import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Result from "effect/Result"
import { memory } from "../../../packages/board/test/sqlite.ts"
import type { Answered } from "../src/Answered.ts"
import { memberCalling, signedInAs } from "../src/Callers.ts"

// The rule every page's route starts from: the gate names who is calling, and the board knows
// them as a member on a screen. Anyone else is refused in the board's words, never let through.

const ADA = "ada@example.com"
const STRANGER = "eve@example.com"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	return board
}

/** What a call comes to when the request carries these headers. */
const calling = <A>(
	work: Effect.Effect<A, Answered, HttpServerRequest.HttpServerRequest>,
	headers: Record<string, string>,
) =>
	Effect.result(
		Effect.provideService(
			work,
			HttpServerRequest.HttpServerRequest,
			HttpServerRequest.fromWeb(new Request("http://kira/api/x", { headers })),
		),
	)

describe("the member calling", () => {
	it.effect("is a member the gate named, as the board knows them, on a screen", () =>
		Effect.gen(function* () {
			const board = setUp()
			const result = yield* calling(memberCalling(board), { [ACTOR_HEADER]: ADA })
			assert.isTrue(Result.isSuccess(result))
			if (Result.isSuccess(result)) {
				assert.strictEqual(result.success.by, ADA)
				assert.strictEqual(result.success.door, "screen")
			}
		}),
	)

	it.effect("is signed out, 401, with no one named", () =>
		Effect.gen(function* () {
			const result = yield* calling(memberCalling(setUp()), {})
			assert.deepStrictEqual(
				Result.isFailure(result) && [result.failure.status, result.failure.message],
				[401, "Signed out"],
			)
			const bare = yield* calling(signedInAs, {})
			assert.deepStrictEqual(
				Result.isFailure(bare) && [bare.failure.status, bare.failure.message],
				[401, "Signed out"],
			)
		}),
	)

	it.effect("is refused in the board's words when the one named is no member", () =>
		Effect.gen(function* () {
			const result = yield* calling(memberCalling(setUp()), { [ACTOR_HEADER]: STRANGER })
			assert.deepStrictEqual(
				Result.isFailure(result) && [result.failure.status, result.failure.message],
				[403, "You aren't a member of this workspace yet."],
			)
		}),
	)

	it.effect("names the email as the gate gave it, for the routes that admit later", () =>
		Effect.gen(function* () {
			const result = yield* calling(signedInAs, { [ACTOR_HEADER]: ADA })
			assert.deepStrictEqual(Result.isSuccess(result) && result.success, ADA)
		}),
	)
})
