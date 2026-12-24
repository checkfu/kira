import { bytes } from "effect/ByteSize"
import * as Effect from "effect/Effect"
import { MaxBodySize } from "effect/http/HttpServerRequest"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import { Answered } from "./Answered.ts"
import { headerOf } from "./SignedDoor.ts"

/** The most any request to the workspace may carry. Its routes for files say their own. */
export const MOST_CALL_BYTES = 16 * 1024 * 1024

/**
 * Whether a call says it carries more than a call may, so it is refused before anything reads it.
 * The reader also counts bytes when the length is missing or understated.
 */
export const saysTooMuch = (request: HttpServerRequest): boolean => {
	const length = Number(headerOf(request, "content-length") ?? "0")
	return Number.isFinite(length) && length > MOST_CALL_BYTES
}

/**
 * Put once around everything the workspace answers, so no route has to remember it: a body is read
 * whole in the one object the workspace is, and one past the cap stops being read there, whatever it
 * said of its length. Files that stream to the bucket are not held, and are not counted here.
 */
export const limitCall = Effect.provideService(MaxBodySize, bytes(MOST_CALL_BYTES))

/** A request's bytes, up to `most`, which may be more than a call's: refused in these words when they are not taken. */
export const sentBytes = (
	request: HttpServerRequest,
	most: number,
	words: { readonly tooBig: string; readonly unread: string },
): Effect.Effect<Uint8Array<ArrayBuffer>, Answered> =>
	request.arrayBuffer.pipe(
		Effect.provideService(MaxBodySize, bytes(most)),
		Effect.mapBoth({
			onSuccess: (buffer) => new Uint8Array(buffer),
			onFailure: ({ reason }) =>
				reason._tag === "RequestParseError" && reason.reason === "BodyTooLarge"
					? new Answered({ status: 413, message: words.tooBig })
					: new Answered({ status: 400, message: words.unread }),
		}),
	)
