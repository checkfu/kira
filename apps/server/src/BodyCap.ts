import { bytes } from "effect/ByteSize"
import * as Effect from "effect/Effect"
import { MaxBodySize } from "effect/http/HttpServerRequest"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import { headerOf } from "./SignedDoor.ts"

/** The most a call to the board or the door may say it carries: files and imports have their own. */
export const MOST_CALL_BYTES = 16 * 1024 * 1024

/**
 * Whether a call says it carries more than a call may, so it is refused before anything reads it.
 * The reader also counts bytes when the length is missing or understated.
 */
export const saysTooMuch = (request: HttpServerRequest): boolean => {
	const length = Number(headerOf(request, "content-length") ?? "0")
	return Number.isFinite(length) && length > MOST_CALL_BYTES
}

export const limitCall = Effect.provideService(MaxBodySize, bytes(MOST_CALL_BYTES))
