import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import { headerOf } from "./SignedDoor.ts"

/** The most a call to the board or the door may say it carries: files and imports have their own. */
export const MOST_CALL_BYTES = 16 * 1024 * 1024

/**
 * Whether a call says it carries more than a call may, so it is refused before anything reads it.
 * A body that does not say its length is left to the platform's own bound.
 */
export const saysTooMuch = (request: HttpServerRequest): boolean => {
	const length = Number(headerOf(request, "content-length") ?? "0")
	return Number.isFinite(length) && length > MOST_CALL_BYTES
}
