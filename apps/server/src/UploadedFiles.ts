import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import { Answered } from "./Answered.ts"

// What a file a person gives a chat or a session is held to, on the server: the same words for both.

/** The biggest file a chat or a session takes. */
export const FILE_BYTES_MOST = 20 * 1024 * 1024

/** The header a file's name comes in, URI-encoded: a path has no room for every name. */
export const FILE_NAME_HEADER = "x-file-name"

/**
 * A file's name as the host places it: the last part of what was sent, without the characters a
 * path can't hold, and never a dot file. Undefined when nothing is left.
 */
export const fileNameOf = (sent: string): string | undefined => {
	const name = (sent.split(/[/\\]/u).at(-1) ?? "")
		// control characters and line breaks: a path holds none
		.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, "")
		.replace(/^\.+/u, "")
		.trim()
		.slice(0, 200)
	return name === "" ? undefined : name
}

const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>, at = 0) =>
	signature.every((byte, index) => bytes[at + index] === byte)

/**
 * What a file is, by its bytes and not by what the browser called it: the pictures and the document
 * a host can read, and "application/octet-stream" for anything else. The browser's word is never
 * the one the host keeps.
 */
export const typeOfBytes = (bytes: Uint8Array): string => {
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
		return "image/png"
	}
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
		return "image/jpeg"
	}
	if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
		return "image/gif"
	}
	if (
		startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
		startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
	) {
		return "image/webp"
	}
	if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) {
		return "application/pdf"
	}
	return "application/octet-stream"
}

/**
 * The file a person sends for a session that has not begun: its cleaned name and its bytes, or why
 * it is not taken. The size is counted here, never the browser's word for it.
 */
export const givenFile = (request: HttpServerRequest) =>
	Effect.gen(function* () {
		const sent = Option.getOrElse(Headers.get(request.headers, FILE_NAME_HEADER), () => "")
		const name = yield* Effect.try({
			try: () => fileNameOf(decodeURIComponent(sent)),
			catch: () => new Answered({ status: 400, message: "That file has no name kira can read." }),
		})
		if (name === undefined) {
			return yield* new Answered({ status: 400, message: "Send the file's name with it." })
		}
		const tooBig = new Answered({
			status: 413,
			message: `${name} is too big: a session takes files up to 20 MB.`,
		})
		if (
			Number(Option.getOrElse(Headers.get(request.headers, "content-length"), () => "0")) >
			FILE_BYTES_MOST
		) {
			return yield* tooBig
		}
		const bytes = new Uint8Array(
			yield* Effect.mapError(
				request.arrayBuffer,
				() => new Answered({ status: 400, message: `${name} couldn't be read.` }),
			),
		)
		if (bytes.length === 0) {
			return yield* new Answered({ status: 400, message: `${name} is empty.` })
		}
		if (bytes.length > FILE_BYTES_MOST) {
			return yield* tooBig
		}
		return { name, bytes }
	})
