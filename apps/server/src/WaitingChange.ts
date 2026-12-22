import type { Board } from "@kira/board/Board"
import { WAITING_TEXT_MOST } from "@kira/board/CodeWaiting"
import type { Actor } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { Answered, askBoard } from "./Answered.ts"
import { attachedAsk } from "./AttachedAsk.ts"
import { UNREAD_MESSAGE } from "./MessagePictures.ts"
export const MessageText = Schema.String.check(Schema.isMaxLength(WAITING_TEXT_MOST))
const WaitingEdit = Schema.Struct({ was: MessageText, text: MessageText })
const TakenBack = Schema.fromJsonString(Schema.Struct({ was: MessageText }))

export const editWaiting = (
	board: Board,
	actor: Actor,
	id: string,
	waited: string,
	email: string,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const body = yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(WaitingEdit)),
			() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
		)
		const read = yield* attachedAsk(board, email, body.text)
		yield* askBoard(() => board.codeWaiting.edit({ session: id, id: waited, ...body, read }, actor))
	})

// Older clients take a message back with an empty DELETE.
export const originalText = Effect.gen(function* () {
	const request = yield* HttpServerRequest
	return yield* Effect.mapError(
		Effect.flatMap(request.text, (text) =>
			text === ""
				? Effect.succeed(undefined)
				: Effect.map(Schema.decodeUnknownEffect(TakenBack)(text), (data) => data.was),
		),
		() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
	)
})
