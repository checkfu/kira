import { ENTER_PATH } from "@kira/board/PreviewNames"
import { fromAnotherSite } from "@kira/board/ScreensDoor"
import { PREVIEW_COOKIE } from "@kira/wire/DataLine"
import type { Open } from "@kira/wire/DataLine"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import type { Grant, PreviewKeys } from "./PreviewKeys.ts"

/**
 * A session's running app, shown on another device than the one it runs on. A browser comes to an
 * address of the app's own with a key from kira's page, is given a cookie for it, and from then on
 * each of its requests goes to the machine, once the board has said that its person still may look.
 *
 * Whoever answers here is the app, or the few words below: nothing of kira's is served beside it.
 */

/** How long a key in an address is good for: as long as it takes to follow a link. */
const TO_ENTER = Duration.minutes(1)
/** How long a browser may stay without coming from kira's page again. */
const TO_STAY = Duration.hours(12)

/** The longest path that is passed on. */
const PATH_MOST = 16_000

export type Looks =
	| { readonly ok: true; readonly machine: string }
	| { readonly ok: false; readonly status: number; readonly error: string }

const words = (status: number, said: string) =>
	HttpServerResponse.text(said, {
		status,
		headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" },
	})
const CLOSED =
	"This preview is not open in this browser. Open it from its session in kira. If it stays closed there, your browser may keep no cookies inside another page: open it in a new tab."

/** The address an app is shown at, for one person. */
export const shownAt = (
	keys: PreviewKeys,
	domain: string,
	looks: Pick<Grant, "session" | "person" | "port">,
) => Effect.map(keys.labelOf(looks), (label) => `https://${label}.${domain}`)

/** The address that lets someone in to look, for kira's page to send their browser to. */
export const entering = (
	keys: PreviewKeys,
	domain: string,
	looks: Omit<Grant, "use" | "until">,
	path: string,
) =>
	Effect.gen(function* () {
		const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(TO_ENTER)
		const key = yield* keys.write({ ...looks, use: "enter", until })
		const url = new URL(ENTER_PATH, yield* shownAt(keys, domain, looks))
		url.searchParams.set("key", key)
		url.searchParams.set("to", path)
		return url.href
	})

export const makePreviews =
	(
		keys: PreviewKeys,
		/** whether this person may look at that port of that run, and on which machine it is */
		may: (grant: Grant) => Effect.Effect<Looks>,
		/** has that machine's data line up, and says whether it had to be waited for */
		reach: (machine: string) => Effect.Effect<"up" | "came" | "away">,
		/** passes a request on to the app, over that line; refused where it went again since */
		pass: (
			machine: string,
			open: Open,
			request: HttpServerRequest,
		) => Effect.Effect<HttpServerResponse.HttpServerResponse>,
	) =>
	(label: string, request: HttpServerRequest) =>
		Effect.gen(function* () {
			const url = new URL(request.originalUrl)
			const now = yield* Clock.currentTimeMillis
			if (url.pathname === ENTER_PATH) {
				const grant = yield* keys.read(url.searchParams.get("key") ?? "", "enter", label, now)
				if (grant === undefined) {
					return words(403, CLOSED)
				}
				const cookie = yield* keys.write({
					...grant,
					use: "stay",
					until: now + Duration.toMillis(TO_STAY),
				})
				// only ever a path of this same address, whatever was asked for
				const asked = url.searchParams.get("to") ?? "/"
				const to = new URL(URL.canParse(asked, url.origin) ? asked : "/", url.origin)
				return HttpServerResponse.empty({
					status: 302,
					headers: {
						// whole: a path alone that begins with two slashes is another address
						location: to.origin === url.origin ? to.href : `${url.origin}/`,
						// shown inside kira's page, which is another site: without the last two no browser keeps it
						"set-cookie": `${PREVIEW_COOKIE}=${cookie}; Path=/; Max-Age=${Duration.toSeconds(TO_STAY)}; HttpOnly; Secure; SameSite=None; Partitioned`,
						"cache-control": "no-store",
						"referrer-policy": "no-referrer",
					},
				})
			}
			const grant = yield* keys.read(request.cookies[PREVIEW_COOKIE] ?? "", "stay", label, now)
			if (grant === undefined) {
				return words(403, CLOSED)
			}
			const isSocket = request.headers["upgrade"]?.toLowerCase() === "websocket"
			// no page but the app's own opens a line to it, or sends it anything. The app can't tell by
			// itself: the machine asks it as a page of its own would (Reach.ts)
			const isRead = !isSocket && (request.method === "GET" || request.method === "HEAD")
			const site = request.headers["sec-fetch-site"] ?? null
			if (
				!isRead &&
				// an app that sends no referrer has its own forms' origin sent as "null"
				site !== "same-origin" &&
				fromAnotherSite({
					method: request.method,
					url: url.href,
					origin: request.headers["origin"] ?? null,
					site,
					upgrade: isSocket,
				})
			) {
				return words(403, "That didn't come from this preview's own page.")
			}
			const path = `${url.pathname}${url.search}`
			if (path.length > PATH_MOST) {
				return words(414, "That address is too long to pass on.")
			}
			const first = yield* may(grant)
			if (!first.ok) {
				return words(first.status, first.error)
			}
			const line = yield* reach(first.machine)
			if (line === "away") {
				return words(503, "This machine can't be reached.")
			}
			// what let them look may have ended while the line was waited for
			const looks = line === "came" ? yield* may(grant) : first
			if (!looks.ok) {
				return words(looks.status, looks.error)
			}
			const { session, port, picked, pick } = grant
			const app = {
				session,
				// the machine passes on to that one only while it shows this session's app there
				port: pick ?? port,
				picked: picked || pick !== undefined,
				path,
				headers: Object.entries(request.headers),
			}
			const protocols = request.headers["sec-websocket-protocol"] ?? ""
			return yield* pass(
				looks.machine,
				isSocket
					? {
							_tag: "Socket",
							...app,
							protocols: protocols
								.split(",")
								.map((each) => each.trim())
								.filter((each) => each !== ""),
						}
					: { _tag: "Request", ...app, method: request.method },
				request,
			)
		})
