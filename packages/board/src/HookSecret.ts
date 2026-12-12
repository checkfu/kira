import { Effect } from "effect"

/**
 * A webhook address's secret: 32 random bytes as hex, shown once, kept only as its SHA-256 digest.
 * A delivery's secret is digested and compared with the kept ones in constant time.
 */

const hex = (bytes: Uint8Array) =>
	Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

/** The SHA-256 of a text, as hex. */
export const digestOf = (text: string) =>
	Effect.promise(async () =>
		hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))),
	)

/** A new secret and its digest. */
export const newHookSecret = Effect.suspend(() => {
	const secret = hex(crypto.getRandomValues(new Uint8Array(32)))
	return Effect.map(digestOf(secret), (digest) => ({ secret, digest }))
})

/** Whether two digests are the same, taking as long whichever character differs. */
export const sameDigest = (one: string, other: string): boolean => {
	if (one.length !== other.length) {
		return false
	}
	let differ = 0
	for (let index = 0; index < one.length; index += 1) {
		differ |= one.charCodeAt(index) ^ other.charCodeAt(index)
	}
	return differ === 0
}

/** Where an automation's webhook is delivered: its id, then its secret. */
export const AUTOMATION_HOOK_PATH = "/api/hooks/automation/"
export const automationHookPath = (id: string, secret: string) =>
	`${AUTOMATION_HOOK_PATH}${encodeURIComponent(id)}/${secret}`
