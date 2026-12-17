import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import { VERIFY_TOLERANCE } from "@kira/board/AutomationDefinition"
import { Effect } from "effect"

/**
 * How a delivery is checked by the scheme its automation picked, against the signing secret its
 * person gave: Web Crypto verifies, which compares in constant time, so a wrong signature is
 * answered in no less time than a right one. A scheme that says when the delivery was signed
 * (StandardWebhooks, Stripe, and a Header one whose delivery carries a Date header) also refuses
 * one that is too old, so a delivery taken once cannot be sent again much later to look new.
 */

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

/** The HMAC key a secret makes, for the hash its scheme signs with. */
const keyOf = (secret: string, hash: "SHA-256" | "SHA-1") =>
	crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash }, false, ["verify"])

/** Whether `signature` is the key's HMAC of `message`. */
const matches = async (
	key: CryptoKey,
	signature: Uint8Array<ArrayBuffer>,
	message: Uint8Array<ArrayBuffer>,
) => crypto.subtle.verify("HMAC", key, signature, message)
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

/**
 * Whether a delivery is signed the way its automation asks. `secret` is the value the person gave
 * for the scheme; false for a delivery whose signature does not check, whose time is too old, or
 * whose headers do not say what the scheme reads.
 */
export const signedDelivery = (
	verification: WebhookVerification,
	secret: string,
	headers: SignedHeaders,
	body: Uint8Array<ArrayBuffer>,
	nowSeconds: number,
): Effect.Effect<boolean> =>
	Effect.promise(async (): Promise<boolean> => {
		switch (verification._tag) {
			case "None": {
				return true
			}
			case "Header": {
				const signature = ofHeader(headers, verification.header)
				if (signature === undefined) {
					return false
				}
				const bare = /^(?:[a-z0-9]+=[\s]*)?(.+)$/iu.exec(signature.trim())?.[1]
				if (bare === undefined) {
					return false
				}
				const sent = Date.parse(headers.of("date")?.trim() ?? "")
				// where the delivery says when it was sent, that is the freshest it may be taken
				if (
					!Number.isNaN(sent) &&
					Math.abs(nowSeconds - sent / 1000) > (verification.tolerance ?? VERIFY_TOLERANCE)
				) {
					return false
				}
				// the signature comes as hex or as base64, and its letters may be either case
				const given = hexBytes(bare.toLowerCase()) ?? base64Bytes(bare)
				if (given === undefined) {
					return false
				}
				const hash = verification.algorithm === "sha1" ? ("SHA-1" as const) : ("SHA-256" as const)
				return matches(await keyOf(secret, hash), given, body)
			}
			case "StandardWebhooks": {
				const id = ofHeader(headers, "webhook-id")
				const at = ofHeader(headers, "webhook-timestamp")
				const signature = ofHeader(headers, "webhook-signature")
				if (id === undefined || id === "" || at === undefined || signature === undefined) {
					return false
				}
				if (!fresh(at, nowSeconds, VERIFY_TOLERANCE)) {
					return false
				}
				const signed = encoder.encode(`${id}.${at.trim()}.`)
				const message = new Uint8Array(signed.byteLength + body.byteLength)
				message.set(signed)
				message.set(body, signed.byteLength)
				const key = await crypto.subtle.importKey(
					"raw",
					secretBytes(secret),
					{ name: "HMAC", hash: "SHA-256" },
					false,
					["verify"],
				)
				// a secret being replaced, the sender signs with both while that goes on
				for (const token of signature.trim().split(/\s+/u)) {
					const given = token.startsWith("v1,") ? base64Bytes(token.slice(3)) : undefined
					if (given !== undefined && (await matches(key, given, message))) {
						return true
					}
				}
				return false
			}
			case "GitHub": {
				const signature = ofHeader(headers, "x-hub-signature-256")
				const given = hexBytes(signature?.trim().replace(/^sha256=/u, "") ?? "")
				if (given === undefined || given.byteLength !== 32) {
					return false
				}
				return matches(await keyOf(secret, "SHA-256"), given, body)
			}
			case "Stripe": {
				const signature = ofHeader(headers, "stripe-signature")
				if (signature === undefined) {
					return false
				}
				const said = /(?:^|,)\s*t=([\s\d]+)\s*(?:,|$)/u.exec(signature)?.[1]
				const stamps = signature.match(/v1=([0-9a-f]+)/giu) ?? []
				if (said === undefined || stamps.length === 0) {
					return false
				}
				if (!fresh(said, nowSeconds, VERIFY_TOLERANCE)) {
					return false
				}
				const signed = encoder.encode(`${said.trim()}.`)
				const message = new Uint8Array(signed.byteLength + body.byteLength)
				message.set(signed)
				message.set(body, signed.byteLength)
				const key = await keyOf(secret, "SHA-256")
				for (const stamp of stamps) {
					const given = hexBytes(stamp.slice(3))
					if (given !== undefined && (await matches(key, given, message))) {
						return true
					}
				}
				return false
			}
		}
	})
