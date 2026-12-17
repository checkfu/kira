import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

/**
 * The door senders outside kira deliver through: no person, no page, only a secret. Every sender
 * has its own. A delivery is read as bytes, up to its sender's most, and checked before anything in
 * it is read. Senders that sign keep their secret and sign the bytes; senders that cannot hold a
 * secret in the address itself. A sender's id for each delivery is kept thirty days, so a replay
 * does nothing again.
 */

export const answer = (status: number, words: string) => HttpServerResponse.text(words, { status })

/** The one answer for an address that is wrong, off, or not there: none says which. */
export const notFound = () => answer(404, "Not Found")

/** A header of the request, if it came. */
export const headerOf = (request: HttpServerRequest, name: string) =>
	Option.getOrUndefined(Headers.get(request.headers, name))

/**
 * A POST's bytes as they came, up to `most`: never the whole of a longer body, which may not say
 * its length. Anything else is answered here.
 */
export const readDelivery = (most: number) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		if (request.method !== "POST") {
			return { refused: answer(405, "Only POST") } as const
		}
		if (Number(headerOf(request, "content-length") ?? "0") > most) {
			return { refused: answer(413, "Too large") } as const
		}
		let weight = 0
		const read = yield* Effect.result(
			request.stream.pipe(
				Stream.takeUntil((chunk) => (weight += chunk.byteLength) > most),
				Stream.mkUint8Array,
			),
		)
		if (read._tag === "Failure") {
			return { refused: answer(400, "Unreadable") } as const
		}
		if (read.success.byteLength > most) {
			return { refused: answer(413, "Too large") } as const
		}
		return { body: read.success, request } as const
	})

/** Bytes from a signature's hex, or undefined for anything that is not one. */
const hexBytes = (hex: string): Uint8Array<ArrayBuffer> | undefined => {
	if (!/^[0-9a-f]{64}$/u.test(hex)) {
		return undefined
	}
	const bytes = new Uint8Array(32)
	for (let index = 0; index < 32; index += 1) {
		bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
	}
	return bytes
}

/**
 * Whether `signature` ("sha256=<hex>") is the secret's HMAC-SHA256 of `body`: checked by Web
 * Crypto's verify, which compares in constant time.
 */
export const signedBy = (secret: string, body: Uint8Array<ArrayBuffer>, signature: string) =>
	Effect.promise(async () => {
		const given = signature.startsWith("sha256=") ? hexBytes(signature.slice(7)) : undefined
		if (given === undefined) {
			return false
		}
		const key = await crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode(secret),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["verify"],
		)
		return crypto.subtle.verify("HMAC", key, given, body)
	})
