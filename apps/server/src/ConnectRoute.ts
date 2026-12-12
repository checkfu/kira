import { actorOf } from "@kira/board/Agents"
import type { Board } from "@kira/board/Board"
import { answering } from "@kira/board/Door"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"

export const CONNECT_PATH = "/door/connect"

const ConnectRequest = Schema.Struct({
	agent: Schema.String,
	client: Schema.String,
	/** The person's choices on the consent page; left out, it may write and isn't trusted. */
	mayWrite: Schema.optional(Schema.Boolean),
	trusted: Schema.optional(Schema.Boolean),
})

/**
 * The person allowed an app on the consent page, so connect a new agent
 * for them. From the door's worker only, which names the person.
 */
export const makeConnectRoute = (board: Board) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const person = yield* Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER))
		const body = yield* Effect.flatMap(request.json, Schema.decodeUnknownEffect(ConnectRequest))
		const at = yield* Clock.currentTimeMillis
		const connected = yield* Effect.fromResult(
			answering(() =>
				board.agents.connect(body.agent, body.client, actorOf(person, null, "screen", at), {
					...(body.mayWrite === undefined ? {} : { mayWrite: body.mayWrite }),
					...(body.trusted === undefined ? {} : { trusted: body.trusted }),
				}),
			),
		)
		return HttpServerResponse.jsonUnsafe({ agent: connected.id })
	}).pipe(Effect.orElseSucceed(() => HttpServerResponse.text("Refused", { status: 403 })))
