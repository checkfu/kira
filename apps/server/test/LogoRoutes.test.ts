import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { LOGO_GATE_PATH } from "@kira/board/Logos"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { makeLogoRoutes } from "../src/LogoRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

const ADA = "ada@example.com"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const routes = builtOf(makeLogoRoutes(board))
	const ask = (who: string | null, init: { readonly method?: string } = {}) =>
		Effect.map(
			answeredBy(
				routes,
				new Request(`http://kira${LOGO_GATE_PATH}`, {
					...init,
					headers: who === null ? {} : { [ACTOR_HEADER]: who },
				}),
			),
			Option.map((answer) => HttpServerResponse.toWeb(answer).status),
		)
	return { ask }
}

// An app's logo is fetched and kept by the worker in front of this server (apps/app/LogoProxy.ts);
// this server only says whether the caller is a member, so the web is no way for anyone else.
describe("the gate in front of an app's logo", () => {
	it.effect("lets a member through with nothing to say", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.deepStrictEqual(yield* ask(ADA), Option.some(204))
		}),
	)

	it.effect("sends away anyone who is not a member, and anyone nobody named", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.deepStrictEqual(yield* ask(null), Option.some(401))
			assert.deepStrictEqual(yield* ask("eve@example.com"), Option.some(403))
		}),
	)

	it.effect("answers no call that is not a read", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.isTrue(Option.isNone(yield* ask(ADA, { method: "POST" })))
		}),
	)
})
