import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { Answered, askBoard } from "./Answered.ts"

/**
 * A member on a screen, as the board knows them: the one place that says through which door a page's
 * request comes (an agent's calls come through the door's own, DoorTools.ts). A stranger is refused.
 */
export const onScreen = (board: Pick<Board, "bots">, email: string, at: number) =>
	board.bots.admit(email, null, "screen", at)

/** The email the gate named as the member calling: a request without one is signed out. */
export const signedInAs = Effect.gen(function* () {
	const request = yield* HttpServerRequest
	return yield* Effect.mapError(
		Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
		() => new Answered({ status: 401, message: "Signed out" }),
	)
})

/** The member calling, on a screen (no bot comes this way): the gate named them, and the board knows them. */
export const memberCalling = (board: Pick<Board, "bots">) =>
	Effect.gen(function* () {
		const email = yield* signedInAs
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => onScreen(board, email, at))
	})
