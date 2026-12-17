import { kindOfBytes, webAddress } from "@kira/board/FromWeb"
import type { LogoAsked } from "@kira/board/Logos"

// An app's logo, fetched once and kept a week. The page asks kira's own address for it, so no
// third-party host is reached from a person's browser and no app learns who reads kira. This runs
// in the stateless worker in front of the board: the picture is kept in the worker's cache and
// never in the workspace's Durable Object, which holds the workspace's own state and nothing the
// web sent. The picture is the app's favicon: its `/favicon.ico`, or the icon its home page names.
// With none, the answer is a tile drawn here, the app's initials on a hue fixed by its address.

/** How long a fetched logo, or the knowledge that there is none, is kept. */
const KEPT_FOR_SECONDS = 7 * 24 * 60 * 60
/** The most a fetched picture may weigh, and the most of a home page read to find its icon link. */
const PICTURE_MOST = 64 * 1024
const HOME_MOST = 256 * 1024
/** How long a site has to send what is read of it, and how many times it may send us on. */
const READ_WITHIN_MS = 10_000
const REDIRECTS = 3

/** The hues a person's avatar is drawn on (Glyph.ts): the tile uses the same, so one app keeps its colour. */
const HUES = [215, 255, 330, 15, 38, 150, 185, 280]

/**
 * Every logo answer's headers: kept a week, and — because a fetched one is another site's own
 * bytes served from kira's origin — never sniffed into a runnable kind and sandboxed so nothing
 * in it runs even as the signed-in member (the file routes' own, FileRoutes.ts).
 */
const KEPT_HEADERS = {
	"cache-control": `private, max-age=${KEPT_FOR_SECONDS}`,
	"x-content-type-options": "nosniff",
	"content-security-policy": "default-src 'none'; sandbox",
} as const

/** A picture the browser may draw. */
interface Picture {
	readonly type: string
	readonly bytes: Uint8Array<ArrayBuffer>
}

/** What reading a site's logo came to: a picture, the finding that there is none, or a failure to read. */
type Found =
	| { readonly _tag: "Picture"; readonly picture: Picture }
	| { readonly _tag: "None" }
	| { readonly _tag: "Failed" }

/** The place logos are kept between requests: the runtime's cache. */
export interface LogoCache {
	readonly match: (key: Request) => Promise<Response | undefined>
	readonly put: (key: Request, response: Response) => Promise<void>
}

/** What a logo is read with: where it is kept, and how the web is asked. */
export interface LogoWorld {
	readonly cache: LogoCache | undefined
	readonly ask: (url: string, init: RequestInit) => Promise<Response>
	/** said of a read that failed, for whoever watches the worker */
	readonly warn: (what: string, cause: unknown) => void
}

const tile = (domain: string): Picture => {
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
	return { type: "image/svg+xml", bytes: new TextEncoder().encode(svg) }
}

const answered = (picture: Picture, cache: string = KEPT_HEADERS["cache-control"]) =>
	new Response(picture.bytes, {
		headers: { ...KEPT_HEADERS, "cache-control": cache, "content-type": picture.type },
	})

/**
 * What a response's body holds, read only up to `most` bytes: past it the read is stopped, and the
 * rest is never fetched. `whole` says a body over it is no answer; otherwise its first `most` bytes are.
 */
const readUpTo = async (
	response: Response,
	most: number,
	whole: boolean,
): Promise<Uint8Array<ArrayBuffer> | undefined> => {
	const reader = response.body?.getReader()
	if (reader === undefined) {
		return new Uint8Array(0)
	}
	const parts: Array<Uint8Array> = []
	let size = 0
	for (;;) {
		const next = await reader.read()
		if (next.done) {
			break
		}
		size += next.value.length
		if (size > most) {
			await reader.cancel()
			if (whole) {
				return undefined
			}
			parts.push(next.value)
			break
		}
		parts.push(next.value)
	}
	const joined = new Uint8Array(Math.min(size, most))
	let at = 0
	for (const part of parts) {
		const room = joined.length - at
		joined.set(part.subarray(0, room), at)
		at += Math.min(part.length, room)
	}
	return joined
}

/** What an address gave: its bytes, none when the site had none to give, or a thrown failure to read. */
const bytesAt = async (
	world: LogoWorld,
	address: string,
	most: number,
	whole: boolean,
): Promise<Uint8Array<ArrayBuffer> | undefined> => {
	let url = webAddress(address)
	// every address, the first and each it sends on to, is checked to be one on the public web
	for (let sent = 0; sent <= REDIRECTS; sent += 1) {
		if (url === undefined) {
			return undefined
		}
		const response = await world.ask(url.href, {
			redirect: "manual",
			signal: AbortSignal.timeout(READ_WITHIN_MS),
		})
		const next = response.headers.get("location")
		if (response.status >= 300 && response.status < 400 && next !== null) {
			await response.body?.cancel()
			url = URL.canParse(next, url.href) ? webAddress(new URL(next, url.href).href) : undefined
			continue
		}
		if (response.status !== 200) {
			await response.body?.cancel()
			return undefined
		}
		return readUpTo(response, most, whole)
	}
	return undefined
}

/**
 * The picture at an address, when it is one a browser may draw and no more than a favicon weighs:
 * what it is comes from its bytes, never from what the site says (FromWeb.ts), save for a drawn
 * kind and an .ico, which no board kind names.
 */
const pictureAt = async (world: LogoWorld, address: string): Promise<Picture | undefined> => {
	const bytes = await bytesAt(world, address, PICTURE_MOST, true)
	if (bytes === undefined || bytes.byteLength === 0) {
		return undefined
	}
	const kind = kindOfBytes(bytes, "picture")
	if (kind !== undefined) {
		return { type: kind, bytes }
	}
	const head = new TextDecoder("latin1").decode(bytes.slice(0, 512))
	// an .ico starts with its own four numbers: no magic the board's kinds name, though it is the
	// commonest favicon
	if (head.startsWith("\u0000\u0000\u0001\u0000")) {
		return { type: "image/x-icon", bytes }
	}
	return /^[\s]{0,512}(?:<\?xml|<svg)/u.test(head) ? { type: "image/svg+xml", bytes } : undefined
}

/** The icon a home page names, as an address on the same host, or none. */
const iconLink = (home: string, domain: string): string | undefined => {
	const named = /<link[^>]*rel=["']?[^"'>]*(shortcut )?icon[^"'>]*["']?[^>]*>/giu.exec(home)
	const href = named === null ? null : /href=["']([^"']+)["']/iu.exec(named[0])
	if (href === null || href[1] === undefined) {
		return undefined
	}
	const at = URL.canParse(href[1], `https://${domain}/`)
		? new URL(href[1], `https://${domain}/`)
		: undefined
	return at !== undefined && at.protocol === "https:" && at.hostname === domain
		? at.href
		: undefined
}

/** What the site gives as its logo. A site that could not be read is no finding that it has none. */
const readLogo = async (world: LogoWorld, domain: string): Promise<Found> => {
	try {
		let picture = await pictureAt(world, `https://${domain}/favicon.ico`)
		if (picture === undefined) {
			const home = await bytesAt(world, `https://${domain}/`, HOME_MOST, false)
			const named =
				home === undefined ? undefined : iconLink(new TextDecoder("latin1").decode(home), domain)
			picture = named === undefined ? undefined : await pictureAt(world, named)
		}
		return picture === undefined ? { _tag: "None" } : { _tag: "Picture", picture }
	} catch (error) {
		world.warn(`logos: ${domain} could not be read`, error)
		return { _tag: "Failed" }
	}
}

/** One read at a time for a domain, here: fifty tiles of one app are one fetch. */
const reading = new Map<string, Promise<Found>>()

const readOnce = (world: LogoWorld, domain: string): Promise<Found> => {
	const going = reading.get(domain)
	if (going !== undefined) {
		return going
	}
	const started = readLogo(world, domain).finally(() => reading.delete(domain))
	reading.set(domain, started)
	return started
}

/** Where a domain's logo is kept in the cache: an address of no site's, so no real request is ever one. */
const keyOf = (domain: string) => new Request(`https://logos.kira.invalid/${domain}`)

/**
 * The cache as far as it answers: one that cannot be read or written is said, and done without,
 * so a logo is still read from its site and answered. The cache is a saving, not a gate.
 */
const fromCache = async <A>(
	world: LogoWorld,
	domain: string,
	work: () => Promise<A> | undefined,
): Promise<A | undefined> => {
	try {
		return await work()
	} catch (error) {
		world.warn(`logos: ${domain} could not be kept in the cache`, error)
		return undefined
	}
}

/**
 * The answer for what a logo request's path named, for a caller that is a member. A name on the
 * public web: from the cache if it is there, else read from the site once, kept for a week,
 * whether a picture or the finding that there is none; a site that could not be read gets a tile
 * for a minute and nothing is kept. A host the door will not fetch, as this machine or a network
 * of one's own, gets its tile for a minute too: the page's one picture is never a broken one.
 */
export const logoAnswer = async (
	world: LogoWorld,
	asked: Extract<LogoAsked, { readonly _tag: "Public" | "Named" }>,
): Promise<Response> => {
	if (asked._tag === "Named") {
		return answered(tile(asked.name), "private, max-age=60")
	}
	const domain = asked.domain
	const kept = await fromCache(world, domain, () => world.cache?.match(keyOf(domain)))
	if (kept !== undefined) {
		return answered({
			type: kept.headers.get("content-type") ?? "image/svg+xml",
			bytes: new Uint8Array(await kept.arrayBuffer()),
		})
	}
	const found = await readOnce(world, domain)
	if (found._tag === "Failed") {
		return answered(tile(domain), "private, max-age=60")
	}
	const picture = found._tag === "Picture" ? found.picture : tile(domain)
	await fromCache(world, domain, () =>
		world.cache?.put(
			keyOf(domain),
			new Response(picture.bytes, {
				headers: {
					"content-type": picture.type,
					"cache-control": `public, max-age=${KEPT_FOR_SECONDS}`,
				},
			}),
		),
	)
	return answered(picture)
}
