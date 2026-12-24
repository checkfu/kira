import type { PushDevice } from "@kira/board/Push"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { Base64Url } from "effect/encoding"
import type * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

/**
 * One push to one browser: the words sealed so that only that browser opens them (RFC 8291, over
 * RFC 8188), and the request signed so that its push service knows whose it is (RFC 8292). The
 * service carries what it cannot read.
 */

/** The workspace's own pair, which each device subscribed under. */
export const PushKeys = Schema.Struct({
	/** the public half as a browser takes it: its 65 bytes, in base64url */
	publicKey: Schema.String,
	/** the private half, as the platform writes a key out */
	privateKey: Schema.Struct({
		kty: Schema.String,
		crv: Schema.String,
		x: Schema.String,
		y: Schema.String,
		d: Schema.String,
	}),
})
export type PushKeys = typeof PushKeys.Type

/** The most a push may hold, sealed: what every push service must take. */
const RECORD = 4096
/** RECORD without what sealing adds: the header (86), the tag (16) and the mark that ends the words (1). */
export const PUSH_BYTES = RECORD - 103
/** How long a push service keeps one for a device that is away. */
const KEEP_SECONDS = 86_400
const SIGNED_FOR_SECONDS = 12 * 3600
/** Whom a push service may ask about these pushes: the project, not whoever runs it. */
const CONTACT = "https://github.com/checkfu/kira"

const encoder = new TextEncoder()
const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
	new Uint8Array(Result.getOrThrow(Base64Url.decode(text)))
const join = (...parts: ReadonlyArray<Uint8Array>): Uint8Array<ArrayBuffer> => {
	const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
	let at = 0
	for (const part of parts) {
		whole.set(part, at)
		at += part.length
	}
	return whole
}

const CURVE = { name: "ECDH", namedCurve: "P-256" }
/** A pair for one push alone, so no two are sealed alike. */
export interface OncePair {
	readonly publicKey: Uint8Array<ArrayBuffer>
	readonly privateKey: CryptoKey
	readonly salt: Uint8Array<ArrayBuffer>
}

const pairOf = async (): Promise<OncePair> => {
	const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"])
	return {
		publicKey: new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
		privateKey: pair.privateKey,
		salt: crypto.getRandomValues(new Uint8Array(16)),
	}
}

const derived = async (
	secret: Uint8Array<ArrayBuffer>,
	salt: Uint8Array<ArrayBuffer>,
	info: Uint8Array<ArrayBuffer>,
	bytes: number,
) => {
	const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"])
	return new Uint8Array(
		await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8),
	)
}

/** The words as only the device opens them. */
export const sealedFor = async (
	device: Pick<PushDevice, "p256dh" | "auth">,
	words: Uint8Array,
	once: OncePair,
): Promise<Uint8Array<ArrayBuffer>> => {
	const theirs = bytesOf(device.p256dh)
	const shared = await crypto.subtle.deriveBits(
		{
			name: "ECDH",
			public: await crypto.subtle.importKey("raw", theirs, CURVE, false, []),
		},
		once.privateKey,
		256,
	)
	const material = await derived(
		new Uint8Array(shared),
		bytesOf(device.auth),
		join(encoder.encode("WebPush: info\0"), theirs, once.publicKey),
		32,
	)
	const key = await derived(
		material,
		once.salt,
		encoder.encode("Content-Encoding: aes128gcm\0"),
		16,
	)
	const nonce = await derived(material, once.salt, encoder.encode("Content-Encoding: nonce\0"), 12)
	const sealed = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv: nonce },
		await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]),
		// 2 marks the last record: a push is one record
		join(words, new Uint8Array([2])),
	)
	const size = new Uint8Array(4)
	new DataView(size.buffer).setUint32(0, RECORD)
	return join(
		once.salt,
		size,
		new Uint8Array([once.publicKey.length]),
		once.publicKey,
		new Uint8Array(sealed),
	)
}

/** A new pair for a workspace. */
export const makePushKeys: Effect.Effect<PushKeys> = Effect.gen(function* () {
	const made = yield* Effect.promise(async () => {
		const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
			"sign",
			"verify",
		])
		return {
			publicKey: Base64Url.encode(
				new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
			),
			privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
		}
	})
	return yield* Effect.orDie(Schema.decodeUnknownEffect(PushKeys)(made))
})

const part = (value: unknown) => Base64Url.encode(JSON.stringify(value))

/** The word a push service checks: that this workspace, whose key the device took, sends it. */
const signedBy = async (keys: PushKeys, endpoint: string, now: number): Promise<string> => {
	const said = `${part({ typ: "JWT", alg: "ES256" })}.${part({
		aud: new URL(endpoint).origin,
		exp: Math.floor(now / 1000) + SIGNED_FOR_SECONDS,
		sub: CONTACT,
	})}`
	const key = await crypto.subtle.importKey(
		"jwk",
		keys.privateKey,
		{ name: "ECDSA", namedCurve: "P-256" },
		false,
		["sign"],
	)
	const signature = await crypto.subtle.sign(
		{ name: "ECDSA", hash: "SHA-256" },
		key,
		encoder.encode(said),
	)
	return `vapid t=${said}.${Base64Url.encode(new Uint8Array(signature))}, k=${keys.publicKey}`
}

/** The push service has no such device any more: it is not to be sent to again. */
export class DeviceGone extends Data.TaggedError("DeviceGone") {}
/** It did not take this push; it may take it later. Said by its status alone: the address is a secret. */
export class NotPushed extends Data.TaggedError("NotPushed")<{ readonly why: string }> {}

/** Sends one push, of PUSH_BYTES at most. */
export const push = (
	web: HttpClient.HttpClient,
	keys: PushKeys,
	device: Pick<PushDevice, "endpoint" | "p256dh" | "auth">,
	words: string,
	urgency: "high" | "low",
): Effect.Effect<void, DeviceGone | NotPushed> =>
	Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		const { body, authorization } = yield* Effect.tryPromise({
			try: async () => ({
				body: await sealedFor(device, encoder.encode(words), await pairOf()),
				authorization: await signedBy(keys, device.endpoint, now),
			}),
			catch: () => new NotPushed({ why: "it could not be sealed for the device" }),
		})
		const { status } = yield* web
			.execute(
				HttpClientRequest.post(device.endpoint).pipe(
					HttpClientRequest.setHeaders({
						authorization,
						ttl: String(KEEP_SECONDS),
						urgency,
						"content-encoding": "aes128gcm",
					}),
					HttpClientRequest.bodyUint8Array(body, "application/octet-stream"),
				),
			)
			.pipe(
				Effect.timeout("15 seconds"),
				Effect.mapError(() => new NotPushed({ why: "the push service did not answer" })),
			)
		if (status === 404 || status === 410) {
			return yield* new DeviceGone()
		}
		if (status < 200 || status > 299) {
			return yield* new NotPushed({ why: `the push service answered ${status}` })
		}
	})
