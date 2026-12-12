import { Option, Schema } from "effect"

/**
 * Who Cloudflare Access let through, read from the token Access signs for
 * every request it admits (the `Cf-Access-Jwt-Assertion` header).
 *
 * The screens' worker serves static files, and such a worker is not handed
 * the signed-in identity directly. A header naming the person could be sent
 * by anyone, so the token is checked instead: it is signed by an Access
 * team's key, it was made for this deployment's sign-in application (its
 * audience tag, which Cloudflare assigns and nobody else can choose), and it
 * has not run out. Only then is its address believed.
 */

const Head = Schema.Struct({ alg: Schema.Literal("RS256"), kid: Schema.String })
const Claims = Schema.Struct({
	iss: Schema.String,
	aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
	exp: Schema.Finite,
	email: Schema.optional(Schema.String),
})
/** A public key as an Access team publishes it. */
export const AccessKey = Schema.Struct({
	kid: Schema.String,
	kty: Schema.Literal("RSA"),
	n: Schema.String,
	e: Schema.String,
})
export type AccessKey = typeof AccessKey.Type
/** What a team's certs address answers. */
export const AccessKeys = Schema.Struct({ keys: Schema.Array(Schema.Unknown) })

/** An Access team's own address, where its keys are published. */
const TEAM = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/u

const bytesOf = (part: string): Uint8Array<ArrayBuffer> | undefined => {
	try {
		const text = atob(part.replaceAll("-", "+").replaceAll("_", "/"))
		const bytes = new Uint8Array(new ArrayBuffer(text.length))
		for (let index = 0; index < text.length; index++) {
			bytes[index] = text.charCodeAt(index)
		}
		return bytes
	} catch {
		return undefined
	}
}

const read = <A>(schema: Schema.Codec<A, string>, part: string): A | undefined => {
	const bytes = bytesOf(part)
	return bytes === undefined
		? undefined
		: Option.getOrUndefined(Schema.decodeOption(schema)(new TextDecoder().decode(bytes)))
}

/** The keys a team publishes, as the caller fetches (and keeps) them. */
export type KeysOf = (team: string) => Promise<ReadonlyArray<AccessKey>>

/**
 * The address of the person an Access token names, lower-cased, or
 * undefined when the token is missing, was not made for `audience`, has run
 * out, or is not signed by its team's key.
 */
export const personIn = async (
	token: string | null,
	given: { readonly audience: string; readonly now: number; readonly keysOf: KeysOf },
): Promise<string | undefined> => {
	const [head = "", body = "", signature = "", ...more] = (token ?? "").split(".")
	if (token === null || signature === "" || more.length > 0 || given.audience === "") {
		return undefined
	}
	const named = read(Schema.fromJsonString(Head), head)
	const claims = read(Schema.fromJsonString(Claims), body)
	const signed = bytesOf(signature)
	if (named === undefined || claims === undefined || signed === undefined) {
		return undefined
	}
	const audiences = typeof claims.aud === "string" ? [claims.aud] : claims.aud
	if (
		!TEAM.test(claims.iss) ||
		!audiences.includes(given.audience) ||
		claims.exp * 1000 <= given.now ||
		claims.email === undefined
	) {
		return undefined
	}
	const key = (await given.keysOf(claims.iss)).find((each) => each.kid === named.kid)
	if (key === undefined) {
		return undefined
	}
	try {
		const imported = await crypto.subtle.importKey(
			"jwk",
			{ kty: key.kty, n: key.n, e: key.e, alg: "RS256", ext: true },
			{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
			false,
			["verify"],
		)
		const good = await crypto.subtle.verify(
			"RSASSA-PKCS1-v1_5",
			imported,
			signed,
			new TextEncoder().encode(`${head}.${body}`),
		)
		return good ? claims.email.toLowerCase() : undefined
	} catch {
		return undefined
	}
}
