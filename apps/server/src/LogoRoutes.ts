import { REFUSAL_STATUS } from "@kira/board/Refused"
import type { RefusalTag } from "@kira/board/Refused"
import type { Actor } from "@kira/board/Values"
import { kindOfBytes } from "@kira/board/FromWeb"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { signedInAs } from "./Callers.ts"
import { bytesAt } from "./FromWeb.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * A connected app's logo, fetched once and kept a week: the browser asks this server for it, so no
 * third-party host is reached from a person's browser, and no app learns who reads kira. The
 * picture is the app's own favicon: its `/favicon.ico`, or the icon its home page names. When there
 * is none, the answer is a tile drawn here — the app's initials on a hue fixed by its address, the
 * way a person's avatar is drawn in the app (Glyph.ts).
 */

const LOGO_PATH = "/api/logo/"
/** How long a fetched logo, or the knowledge that there is none, is kept. */
const LOGO_KEPT_FOR = 7 * 24 * 60 * 60 * 1000
/** The most a fetched picture may weigh, and the most of a home page read to find its icon link. */
const PICTURE_MOST = 64 * 1024
const HOME_MOST = 256 * 1024

/** Names no site on the public web has: this machine's, and those of a network of one's own. */
const NOT_PUBLIC = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp)$/u

/** The hues a person's avatar is drawn on (Glyph.ts): the tile uses the same, so one app keeps its colour. */
const HUES = [215, 255, 330, 15, 38, 150, 185, 280]

interface Picture {
	readonly type: string
	readonly bytes: Uint8Array
}

const tile = (domain: string) => {
	let hash = 0
	for (let i = 0; i < domain.length; i++) {
		hash = (hash * 31 + domain.charCodeAt(i)) >>> 0
	}
	const hue = HUES[hash % HUES.length]
	const labels = domain.split(".")
	const first = labels[0]?.[0] ?? ""
	const last = labels.length > 1 ? (labels.at(-1)?.[0] ?? "") : ""
	const letters = `${first}${last}`.toLocaleUpperCase().slice(0, 2)
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" rx="10" fill="hsl(${hue} 70% 93%)"/><text x="24" y="31" font-family="system-ui, sans-serif" font-size="20" font-weight="600" text-anchor="middle" fill="hsl(${hue} 45% 30%)">${letters}</text></svg>`
	return HttpServerResponse.uint8Array(new TextEncoder().encode(svg), {
		contentType: "image/svg+xml",
		headers: KEPT_HEADERS,
	})
}

/**
 * Every logo answer's headers: kept a week, and — because a fetched one is another site's own
 * bytes served from kira's origin — never sniffed into a runnable kind and sandboxed so nothing
 * in it runs even as the signed-in member (the file routes' own, FileRoutes.ts).
 */
const KEPT_HEADERS = {
	"cache-control": `private, max-age=${LOGO_KEPT_FOR / 1000}`,
	"x-content-type-options": "nosniff",
	"content-security-policy": "default-src 'none'; sandbox",
} as const

const kept = (picture: Picture) =>
	HttpServerResponse.uint8Array(picture.bytes, {
		contentType: picture.type,
		headers: KEPT_HEADERS,
	})

// An .ico starts with its own four numbers: no magic the board's kinds name, though it is the
// commonest favicon. Compared on the head, not matched by a regular expression.
const isIco = (head: string) => head.startsWith("\u0000\u0000\u0001\u0000")

/**
 * The picture at an address, when it is one a browser may draw and no more than a favicon weighs:
 * what it is comes from its bytes, never from what the site says (FromWeb.ts), save for a drawn
 * kind and an .ico, which no board kind names.
 */
const pictureAt = (address: string): Effect.Effect<Picture | undefined> =>
	Effect.map(bytesAt(address), ({ bytes }) => {
		if (bytes.byteLength === 0 || bytes.byteLength > PICTURE_MOST) {
			return undefined
		}
		const kind = kindOfBytes(bytes, "picture")
		if (kind !== undefined) {
			return { type: kind, bytes }
		}
		const head = new TextDecoder("latin1").decode(bytes.slice(0, 512))
		if (isIco(head)) {
			return { type: "image/x-icon", bytes }
		}
		if (/^[\s]{0,512}(?:<\?xml|<svg)/u.test(head)) {
			return { type: "image/svg+xml", bytes }
		}
		return undefined
	}).pipe(Effect.orElseSucceed(() => undefined))

/** The icon a home page names, as an address on the same host, or none. */
const iconLink = (home: string, domain: string): string | undefined => {
	const named = /<link[^>]*rel=["']?[^"'>]*(shortcut )?icon[^"'>]*["']?[^>]*>/giu.exec(home)
	if (named === null) {
		return undefined
	}
	const href = /href=["']([^"']+)["']/iu.exec(named[0])
	if (href === null || href[1] === undefined) {
		return undefined
	}
	try {
		const at = new URL(href[1], `https://${domain}/`)
		return at.protocol === "https:" && at.hostname === domain ? at.href : undefined
	} catch {
		return undefined
	}
}

/** What the member check answers: the actor on the page, or the refusal named. */
export type MemberAnswer =
	| { readonly ok: true; readonly actor: Actor }
	| { readonly ok: false; readonly tag: RefusalTag; readonly why: string }

/** Who on a page may ask for a logo: answered wherever the workspace is not, so it is asked. */
export type Member = (email: string, at: number) => Effect.Effect<MemberAnswer>

export const makeLogoRoutes = (member: Member) => {
	// what was fetched, by domain: a week, for a picture and for the answer that there is none
	const keptLogos = new Map<string, { readonly at: number; readonly found: Picture | null }>()

	const logoOf = (domain: string) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			const had = keptLogos.get(domain)
			if (had !== undefined && now - had.at < LOGO_KEPT_FOR) {
				return had.found
			}
			let found = yield* pictureAt(`https://${domain}/favicon.ico`)
			if (found === undefined) {
				const home = yield* bytesAt(`https://${domain}/`)
				const named =
					home.bytes.byteLength > HOME_MOST
						? undefined
						: iconLink(new TextDecoder("latin1").decode(home.bytes.slice(0, HOME_MOST)), domain)
				found = named === undefined ? undefined : yield* pictureAt(named)
			}
			// none is kept too, so a domain with no logo is not asked for again on every tile
			const keptFound = found ?? null
			keptLogos.set(domain, { at: now, found: keptFound })
			return keptFound
		}).pipe(Effect.orElseSucceed(() => null))

	const one = (domain: string) =>
		Effect.gen(function* () {
			// a network's own name is no domain the web is asked for
			if (NOT_PUBLIC.test(domain)) {
				return yield* new Answered({ status: 404, message: "That isn't a domain kira asks for." })
			}
			// only a member's page asks: this is no way to the web for anyone else
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const who = yield* member(email, at)
			if (!who.ok) {
				return yield* new Answered({ status: REFUSAL_STATUS[who.tag], message: who.why })
			}
			const found = yield* logoOf(domain)
			return found === null ? tile(domain) : kept(found)
		})

	// a domain as the route's own part, read as the path says it: letters, digits and dashes, two
	// labels or more, an alphabetic ending — never a bare address (every label a number would fail
	// the ending), a path, or a bad escape
	const OfDomain = Schema.Struct({
		domain: Schema.String.check(
			Schema.isPattern(
				/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/u,
			),
		),
	})

	const routes = HttpRouter.add(
		"GET",
		`${LOGO_PATH}:domain`,
		partsOf(OfDomain).pipe(
			Effect.flatMap(({ domain }) =>
				one(domain).pipe(
					Effect.catchTag("Answered", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					answeringFault("logos: a read failed", "kira couldn't read that logo."),
				),
			),
		),
	)

	/** Answers a logo call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
