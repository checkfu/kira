import { actorOf } from "@kira/board/Bots"
import { readConnect } from "@kira/board/Connect"
import type { Board } from "@kira/board/Board"
import { answering } from "@kira/board/Door"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"

export { CONNECT_PATH } from "@kira/board/Connect"

/**
 * The person allowed an app on the consent page, so connect a new bot
 * for them. From the door's worker only, which names the person.
 */
export const makeConnectRoute = (board: Board) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const person = yield* Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER))
		const body = yield* Effect.flatMap(request.json, (sent) => {
			const read = readConnect(sent)
			return read === undefined ? Effect.fail("unread") : Effect.succeed(read)
		})
		const at = yield* Clock.currentTimeMillis
		const connected = yield* Effect.fromResult(
			answering(() =>
				board.bots.connect(body.bot, body.client, actorOf(person, null, "screen", at), {
					...(body.mayWrite === undefined ? {} : { mayWrite: body.mayWrite }),
					...(body.trusted === undefined ? {} : { trusted: body.trusted }),
				}),
			),
		)
		return HttpServerResponse.jsonUnsafe({ bot: connected.id })
	}).pipe(Effect.orElseSucceed(() => HttpServerResponse.text("Refused", { status: 403 })))
