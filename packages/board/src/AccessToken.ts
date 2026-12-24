import { Option, Schema } from "effect"

/**
 * Who Cloudflare Access let through, read from the token Access signs for
 * every request it admits (the `Cf-Access-Jwt-Assertion` header).
 *
 * The screens' worker serves static files, and such a worker is not handed
 * the signed-in identity directly. A header naming the person could be sent
 * by anyone, so the token is checked instead: it is signed by a key
 * of this deployment's own Access team, it was made for this deployment's sign-in application (its
 * audience tag, which Cloudflare assigns and nobody else can choose), and it
 * has not run out. Only then is its address believed.
 */

const Head = Schema.Struct({ alg: Schema.Literal("RS256"), kid: Schema.String })
const Claims = Schema.Struct({
	iss: Schema.String,
	aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
	exp: Schema.Finite,
	nbf: Schema.optional(Schema.Finite),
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
const AccessKeys = Schema.Struct({ keys: Schema.Array(Schema.Unknown) })

/** An Access team's own address, where its keys are published. */
const ACCESS_TEAM = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/u

/** The address of the team whose domain an account names, as its tokens say it; undefined for no team's. */
export const accessTeamAt = (domain: string | null | undefined): string | undefined => {
	const address = `https://${(domain ?? "").trim().toLowerCase()}`
	return ACCESS_TEAM.test(address) ? address : undefined
}

/** The most a token may weigh, in characters. Access's own are about 1 KB. */
const TOKEN_MOST = 8 * 1024
/** How far apart two clocks may be when a token says from when it counts. */
const CLOCKS_APART = 60_000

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

/** The key a team publishes under this name, if it does. */
export type KeyOf = (team: string, kid: string) => Promise<AccessKey | undefined>

/** How long a team's published keys are believed before they are read again. */
const KEYS_LAST = 10 * 60_000
/** How soon a team is asked again for a key it didn't have: teams change keys every few weeks. */
const MISSING_WAIT = 60_000
/** How soon a team that didn't answer is asked again: nobody new is let in meanwhile. */
const FAILED_WAIT = 5000
/** The longest a team may take to answer, and the most it may say. */
const KEYS_WAIT = 5000
const KEYS_MOST = 128 * 1024
/** The most teams remembered. A deployment has one. */
const TEAMS_MOST = 8

/** What was last read of a team's keys: them, until when they count, and when it may be asked again. */
interface Kept {
	readonly keys: ReadonlyArray<AccessKey>
	readonly until: number
	readonly again: number
}

/** An answer's text, or undefined once it weighs more than `most` bytes. */
const textWithin = async (answer: Response, most: number): Promise<string | undefined> => {
	const decoder = new TextDecoder()
	let weight = 0
	let text = ""
	for await (const chunk of answer.body ?? []) {
		weight += chunk.byteLength
		if (weight > most) {
			return undefined
		}
		text += decoder.decode(chunk, { stream: true })
	}
	return text + decoder.decode()
}

/** The keys a team publishes now; undefined when it didn't answer, or not with keys. */
const published = async (
	team: string,
	ask: (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>,
): Promise<ReadonlyArray<AccessKey> | undefined> => {
	try {
		const answer = await ask(`${team}/cdn-cgi/access/certs`, {
			signal: AbortSignal.timeout(KEYS_WAIT),
		})
		const text = answer.ok ? await textWithin(answer, KEYS_MOST) : undefined
		return Option.getOrUndefined(
			Schema.decodeUnknownOption(Schema.fromJsonString(AccessKeys))(text),
		)?.keys.flatMap((key) => Option.toArray(Schema.decodeUnknownOption(AccessKey)(key)))
	} catch {
		return undefined
	}
}

/**
 * Teams' keys, read from each team and kept for a while. A key that isn't among them is looked
 * for again, since a team changes its keys, but not for every token that names one. A team that
 * doesn't answer leaves the keys it gave before in use.
 */
export const makeKeyOf = (
	ask: (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>,
	clock: () => number,
): KeyOf => {
	const teams = new Map<string, Kept>()
	return async (team, kid) => {
		const named = (keys: ReadonlyArray<AccessKey>) => keys.find((key) => key.kid === kid)
		const kept = teams.get(team)
		const held = named(kept?.keys ?? [])
		if (
			kept !== undefined &&
			(clock() < kept.again || (held !== undefined && clock() < kept.until))
		) {
			return held
		}
		const read = await published(team, ask)
		const now = clock()
		const next: Kept =
			read === undefined
				? { keys: kept?.keys ?? [], until: kept?.until ?? now, again: now + FAILED_WAIT }
				: { keys: read, until: now + KEYS_LAST, again: now + MISSING_WAIT }
		teams.delete(team)
		teams.set(team, next)
		for (const oldest of [...teams.keys()].slice(0, -TEAMS_MOST)) {
			teams.delete(oldest)
		}
		return named(next.keys)
	}
}

/**
 * The address of the person an Access token names, lower-cased, or
 * undefined when the token is missing, was not made for `audience`, has run
 * out or doesn't count yet, or is not signed by its team's key. Only the
 * deployment's own team is believed, and no other is asked for its keys.
 */
export const personIn = async (
	token: string | null,
	given: {
		readonly audience: string
		/** The deployment's own team; an empty one believes nobody. */
		readonly team: string
		readonly now: number
		readonly keyOf: KeyOf
	},
): Promise<string | undefined> => {
	if (token === null || token.length > TOKEN_MOST) {
		return undefined
	}
	const [head = "", body = "", signature = "", ...more] = token.split(".")
	if (signature === "" || more.length > 0 || given.audience === "") {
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
		!ACCESS_TEAM.test(claims.iss) ||
		claims.iss !== given.team ||
		!audiences.includes(given.audience) ||
		claims.exp * 1000 <= given.now ||
		(claims.nbf ?? 0) * 1000 > given.now + CLOCKS_APART ||
		claims.email === undefined
	) {
		return undefined
	}
	const key = await given.keyOf(claims.iss, named.kid)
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
