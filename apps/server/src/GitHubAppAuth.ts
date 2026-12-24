import * as Effect from "effect/Effect"
import { Base64, Base64Url } from "effect/encoding"
import * as Result from "effect/Result"

// How an app proves to GitHub that it is itself: a short-lived note it signs with its private key.
// GitHub gives that key as PKCS#1, and Web Crypto takes only PKCS#8, which is the same key with a
// line in front that says what kind it is.

const encoder = new TextEncoder()

/** A DER value: its tag, its length, and what it holds. */
const der = (tag: number, ...parts: ReadonlyArray<Uint8Array>): Uint8Array => {
	const size = parts.reduce((sum, part) => sum + part.length, 0)
	const bytes: Array<number> = []
	for (let left = size; left > 0; left = Math.floor(left / 256)) {
		bytes.unshift(left % 256)
	}
	const length = size < 128 ? [size] : [0x80 + bytes.length, ...bytes]
	const whole = new Uint8Array(1 + length.length + size)
	whole.set([tag, ...length])
	let at = 1 + length.length
	for (const part of parts) {
		whole.set(part, at)
		at += part.length
	}
	return whole
}

/** Version 0, and "an RSA key" as its object identifier says it. */
const RSA = [
	Uint8Array.of(0x02, 0x01, 0x00),
	Uint8Array.from([
		0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
	]),
]

/** The key's bytes as PKCS#8, from either way of writing it. */
const pkcs8 = (pem: string): Uint8Array<ArrayBuffer> => {
	const inner = Result.getOrThrow(
		Base64.decode(pem.replaceAll(/-----[A-Z ]+-----/gu, "").replaceAll(/\s/gu, "")),
	)
	return new Uint8Array(
		pem.includes("BEGIN RSA PRIVATE KEY") ? der(0x30, ...RSA, der(0x04, inner)) : inner,
	)
}

/** How long a note is good for: GitHub takes ten minutes at most. */
const NOTE_LASTS = 9 * 60
/** Its start is set back a little, so a clock that is behind ours does not refuse it. */
const SLACK = 60

/** The note, or undefined where the key is not one that can sign. */
export const appNote = (app: number, pem: string, now: number): Effect.Effect<string | undefined> =>
	Effect.promise(async () => {
		try {
			const key = await crypto.subtle.importKey(
				"pkcs8",
				pkcs8(pem),
				{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
				false,
				["sign"],
			)
			const at = Math.floor(now / 1000)
			const words = [
				{ alg: "RS256", typ: "JWT" },
				{ iat: at - SLACK, exp: at + NOTE_LASTS, iss: String(app) },
			]
				.map((part) => Base64Url.encode(JSON.stringify(part)))
				.join(".")
			const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(words))
			return `${words}.${Base64Url.encode(new Uint8Array(signature))}`
		} catch {
			return undefined
		}
	})
