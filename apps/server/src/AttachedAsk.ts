import { hostsFrom } from "@kira/board/Attached"
import type { AttachedItem } from "@kira/board/Attached"
import { attachedFor } from "@kira/board/AttachedRead"
import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import { Answered } from "./Answered.ts"

// What a message to a session names of kira (Attached.ts), read for the person who sent it before
// the message goes: what is read goes with it; a thing that cannot be read stops it, in words.

/**
 * What the words name, read for `email`, as the request's host knows this workspace. Fails with the
 * words that say what could not be read, so nothing is sent without it.
 */
export const attachedAsk = (
	board: Board,
	email: string,
	text: string,
): Effect.Effect<ReadonlyArray<AttachedItem>, Answered, HttpServerRequest> =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const at = yield* Clock.currentTimeMillis
		const hosts = hostsFrom((name) => Option.getOrUndefined(Headers.get(request.headers, name)))
		const read = attachedFor(board, email, at, text, hosts)
		return read._tag === "Refused"
			? yield* new Answered({ status: 409, message: read.why })
			: read._tag === "Nothing"
				? []
				: read.items
	})
