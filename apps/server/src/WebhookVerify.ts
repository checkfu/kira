import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import { VERIFY_TOLERANCE } from "@kira/board/AutomationDefinition"
import { Effect, Schema } from "effect"

/**
 * How a delivery is checked by the scheme its automation picked, against the signing secret its
 * person gave: Web Crypto signs the delivery once, and every byte of each signature sent is compared
 * with that, so a wrong one is answered in no less time than a right one, and a header that holds
 * thousands of them costs no more than one. A scheme that says when the delivery was signed
 * (StandardWebhooks, Stripe, and a Header one whose delivery carries a Date header) also refuses
 * one that is too old, so a delivery taken once cannot be sent again much later to look new.
 *
 * What a check says is tagged, so a delivery refused is kept as a sample with the true reason: a
 * header not sent is not a wrong signature. One failure is an error and not a verdict: Web Crypto
 * refuses to make a key of a secret that decodes to no bytes ("whsec_" alone passes the form), and
 * the person is told to give the value again, where a fault would have answered 500.
 */

/** Web Crypto could not make the key a scheme verifies with from the secret its person gave. */
export class SigningKeyRefused extends Schema.TaggedError<
	SigningKeyRefused,
	{ readonly brand: unique symbol }
>()("SigningKeyRefused", { cause: Schema.Unknown }) {}

/** What a check said of a delivery. */
export const SignatureVerdict = Schema.Union([
	Schema.TaggedStruct("Verified", {}),
	/** the header the scheme reads was not sent, or says nothing */
	Schema.TaggedStruct("MissingHeader", {}),
	/** the scheme says when it was signed, and that is too far from now */
	Schema.TaggedStruct("Stale", {}),
	/** what was sent is not the secret's signature of this delivery */
	Schema.TaggedStruct("Mismatch", {}),
])
export type SignatureVerdict = typeof SignatureVerdict.Type

const VERIFIED: SignatureVerdict = { _tag: "Verified" }
const MISSING_HEADER: SignatureVerdict = { _tag: "MissingHeader" }
const STALE: SignatureVerdict = { _tag: "Stale" }
const MISMATCH: SignatureVerdict = { _tag: "Mismatch" }

/** What a refused delivery was not taken for, kept beside its sample and said in the answer. */
export const WHY_SIGNATURE = "The signature didn't match"
export const WHY_MISSING_HEADER = "The header it checks was not sent"
const WHY_STALE = "The signature is too old"
export const WHY_NO_SECRET =
	"No signing secret is kept for this check yet: give its value on the card"
export const WHY_NO_KEY = "Its signing secret makes no key: give its value again"

/**
 * What the door keeps of a delivery's check: it verified, or it was refused, with the words
 * said beside its sample and in the answer.
 */
export const SignatureSaid = Schema.Union([
	Schema.TaggedStruct("Verified", {}),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
])
export type SignatureSaid = typeof SignatureSaid.Type
export const CHECKED: SignatureSaid = { _tag: "Verified" }

/** A verdict as the door says it. */
export const saidOf = (verdict: SignatureVerdict): SignatureSaid => {
	switch (verdict._tag) {
		case "Verified":
			return CHECKED
		case "MissingHeader":
			return { _tag: "Refused", why: WHY_MISSING_HEADER }
		case "Stale":
			return { _tag: "Refused", why: WHY_STALE }
		case "Mismatch":
			return { _tag: "Refused", why: WHY_SIGNATURE }
	}
}

/** The headers a delivery carries, by the name each is sent under. */
interface SignedHeaders {
	readonly of: (name: string) => string | undefined
}

const encoder = new TextEncoder()

/** Bytes from a signature's hex, or undefined for anything that is not one. */
const hexBytes = (hex: string): Uint8Array<ArrayBuffer> | undefined => {
	if (!/^[0-9a-f]+$/u.test(hex) || hex.length % 2 !== 0) {
		return undefined
	}
	const bytes = new Uint8Array(hex.length / 2)
	for (let index = 0; index < bytes.length; index += 1) {
		bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
	}
	return bytes
}

/** Bytes from a signature's base64, or undefined for anything that is not one: letters alone of
 * the wrong length are well-formed and still not decoded, and that is no reason to throw. */
const base64Bytes = (written: string): Uint8Array<ArrayBuffer> | undefined => {
	if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(written)) {
		return undefined
	}
	let decoded: string
	try {
		decoded = atob(written)
	} catch {
		return undefined
	}
	const bytes = new Uint8Array(decoded.length)
	for (let index = 0; index < bytes.length; index += 1) {
		bytes[index] = decoded.charCodeAt(index)
	}
	return bytes
}

/** The secret's HMAC of `message`, by the hash its scheme signs with. */
const hmacOf = async (
	secret: Uint8Array<ArrayBuffer>,
	hash: "SHA-256" | "SHA-1",
	message: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> => {
	const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash }, false, ["sign"])
	return new Uint8Array(await crypto.subtle.sign("HMAC", key, message))
}

/** Whether two are the same bytes, taking as long whichever byte differs. */
const sameBytes = (one: Uint8Array, other: Uint8Array): boolean => {
	if (one.byteLength !== other.byteLength) {
		return false
	}
	let apart = 0
	for (let index = 0; index < one.byteLength; index += 1) {
		apart |= (one[index] ?? 0) ^ (other[index] ?? 0)
	}
	return apart === 0
}

/**
 * Whether two secrets are the same bytes: each is hashed first, and every byte of the hashes is
 * read whatever the secrets are, so how long it takes says nothing of how much of them matched.
 */
const sameSecret = async (one: string, other: string): Promise<boolean> => {
	const [mine, theirs] = await Promise.all([
		crypto.subtle.digest("SHA-256", encoder.encode(one)),
		crypto.subtle.digest("SHA-256", encoder.encode(other)),
	])
	return sameBytes(new Uint8Array(mine), new Uint8Array(theirs))
}

/** Whether a time the scheme says is within how old a delivery may be. */
const fresh = (said: string, nowSeconds: number, toleranceSeconds: number): boolean => {
	if (!/^\d{1,12}$/u.test(said.trim())) {
		return false
	}
	return Math.abs(nowSeconds - Number(said.trim())) <= toleranceSeconds
}
/** The signing secret as the sender holds it: the scheme's prefix says the bytes after it are base64. */
const secretBytes = (secret: string): Uint8Array<ArrayBuffer> => {
	if (!secret.startsWith("whsec_")) {
		return encoder.encode(secret)
	}
	const bare = secret.slice(6)
	return base64Bytes(bare) ?? encoder.encode(bare)
}

/** A signature header's own name in the case it may come under. */
const ofHeader = (headers: SignedHeaders, name: string) =>
	headers.of(name.toLowerCase()) ?? headers.of(name.toUpperCase()) ?? headers.of(name)

/** `message` then `body` as one message, the way a scheme that signs a time and an id signs them. */
const signedWith = (message: string, body: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => {
	const signed = encoder.encode(message)
	const whole = new Uint8Array(signed.byteLength + body.byteLength)
	whole.set(signed)
	whole.set(body, signed.byteLength)
	return whole
}

/** The check itself: a verdict for what was sent, and a rejection only where the secret makes no key. */
const checkDelivery = async (
	verification: WebhookVerification,
	secret: string,
	headers: SignedHeaders,
	body: Uint8Array<ArrayBuffer>,
	nowSeconds: number,
): Promise<SignatureVerdict> => {
	switch (verification._tag) {
		case "None": {
			return VERIFIED
		}
		case "Header": {
			const signature = ofHeader(headers, verification.header)
			if (signature === undefined) {
				return MISSING_HEADER
			}
			const bare = /^(?:[a-z0-9]+=[\s]*)?(.+)$/iu.exec(signature.trim())?.[1]
			if (bare === undefined) {
				return MISMATCH
			}
			// the Date header is the sender's own and is not signed: where it is sent at all, a
			// delivery older than the tolerance is refused; one that leaves it out is not dated,
			// and this scheme alone cannot stop a replay of a delivery taken once (see the
			// scheme's words in AutomationDefinition.ts)
			const sent = Date.parse(headers.of("date")?.trim() ?? "")
			if (
				!Number.isNaN(sent) &&
				Math.abs(nowSeconds - sent / 1000) > (verification.tolerance ?? VERIFY_TOLERANCE)
			) {
				return STALE
			}
			// the signature comes as hex or as base64, and its letters may be either case
			const given = hexBytes(bare.toLowerCase()) ?? base64Bytes(bare)
			if (given === undefined) {
				return MISMATCH
			}
			const hash = verification.algorithm === "sha1" ? ("SHA-1" as const) : ("SHA-256" as const)
			const signed = await hmacOf(encoder.encode(secret), hash, body)
			return sameBytes(given, signed) ? VERIFIED : MISMATCH
		}
		case "SharedToken": {
			// the token the person shares with the sender, sent as it is: it signs nothing and
			// dates nothing, so a delivery taken once can be sent again, and only the body
			// digest tells the same words apart from new ones (AutomationHook.ts)
			const given = ofHeader(headers, verification.header)?.trim()
			if (given === undefined || given === "") {
				return MISSING_HEADER
			}
			return (await sameSecret(secret, given)) ? VERIFIED : MISMATCH
		}
		case "StandardWebhooks": {
			const id = ofHeader(headers, "webhook-id")
			const at = ofHeader(headers, "webhook-timestamp")
			const signature = ofHeader(headers, "webhook-signature")
			if (id === undefined || id === "" || at === undefined || signature === undefined) {
				return MISSING_HEADER
			}
			if (!fresh(at, nowSeconds, VERIFY_TOLERANCE)) {
				return STALE
			}
			const signed = await hmacOf(
				secretBytes(secret),
				"SHA-256",
				signedWith(`${id}.${at.trim()}.`, body),
			)
			// a secret being replaced, the sender signs with both while that goes on
			for (const token of signature.trim().split(/\s+/u)) {
				const given = token.startsWith("v1,") ? base64Bytes(token.slice(3)) : undefined
				if (given !== undefined && sameBytes(given, signed)) {
					return VERIFIED
				}
			}
			return MISMATCH
		}
		case "GitHub": {
			const signature = ofHeader(headers, "x-hub-signature-256")
			if (signature === undefined) {
				return MISSING_HEADER
			}
			const given = hexBytes(signature.trim().replace(/^sha256=/u, ""))
			if (given === undefined || given.byteLength !== 32) {
				return MISMATCH
			}
			const signed = await hmacOf(encoder.encode(secret), "SHA-256", body)
			return sameBytes(given, signed) ? VERIFIED : MISMATCH
		}
		case "Stripe": {
			const signature = ofHeader(headers, "stripe-signature")
			if (signature === undefined) {
				return MISSING_HEADER
			}
			const said = /(?:^|,)\s*t=([\s\d]+)(?:,|$)/u.exec(signature)?.[1]
			const stamps = signature.match(/v1=([0-9a-f]+)/giu) ?? []
			if (said === undefined || stamps.length === 0) {
				return MISSING_HEADER
			}
			if (!fresh(said, nowSeconds, VERIFY_TOLERANCE)) {
				return STALE
			}
			const signed = await hmacOf(
				encoder.encode(secret),
				"SHA-256",
				signedWith(`${said.trim()}.`, body),
			)
			for (const stamp of stamps) {
				const given = hexBytes(stamp.slice(3))
				if (given !== undefined && sameBytes(given, signed)) {
					return VERIFIED
				}
			}
			return MISMATCH
		}
	}
}

/**
 * Whether a delivery is signed the way its automation asks. `secret` is the value the person gave
 * for the scheme. The verdict says a delivery checked, or why it did not: a signature that is
 * not the secret's, a time too old, or a header the scheme reads that was not sent. The effect
 * fails only where Web Crypto refuses the secret itself, as an empty one.
 */
export const signedDelivery = (
	verification: WebhookVerification,
	secret: string,
	headers: SignedHeaders,
	body: Uint8Array<ArrayBuffer>,
	nowSeconds: number,
): Effect.Effect<SignatureVerdict, SigningKeyRefused> =>
	Effect.tryPromise({
		try: () => checkDelivery(verification, secret, headers, body, nowSeconds),
		catch: (cause) => new SigningKeyRefused({ cause }),
	})
