import type { Board } from "@kira/board/Board"
import { filesNamedIn, forVisitor, ShareState } from "@kira/board/DocShares"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Stream from "effect/Stream"
import { Answered, askBoard } from "./Answered.ts"
import { answeringFault } from "./Recover.ts"

/**
 * A link to one design or whiteboard that anyone with the address may open, to look and nothing
 * else (DocShares.ts). A member's three routes, and the one anyone may call:
 *
 *   GET    /api/docs/:id/share   whether it has a link, who made it, when
 *   PUT    /api/docs/:id/share   turns it on, or makes a new link (the old address stops): answers the
 *                                secret, which is shown this once and never kept
 *   DELETE /api/docs/:id/share   turns it off: the address opens nothing from then on
 *   GET    /api/share/:secret    what the link shows, read only, with no sign-in: the record's title,
 *                                and a design's pages as HTML or a whiteboard's shapes
 *
 * What the link shows is what the record holds and nothing of the workspace around it: no
 * comments, no people, no history. A design's images are files of the workspace and are not served
 * to a visitor: they show as missing. What a link shows is never cached, and no search finds it.
 */

export const SHARE_PATH = "/api/share/"
const DOC_ROUTE = /^\/api\/docs\/([A-Za-z0-9_-]{1,120})\/share$/u
const SECRET = /^[0-9a-f]{64}$/u
const FILE_ROUTE = /^\/api\/share\/([0-9a-f]{64})\/file\/([A-Za-z0-9_-]{1,64})$/u

type Answer<R> = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered,
	HttpServerRequest | R
>

const HEADERS = {
	"cache-control": "no-store",
	"x-robots-tag": "noindex, nofollow",
	"referrer-policy": "no-referrer",
} as const

const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: HEADERS })

/** What the routes need of the bucket: a file's bytes under its key. */
export interface ShareBucket<E, R, BodyE> {
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, BodyE> } | null, E, R>
}

export const makeShareRoutes = <E, R, BodyE>(board: Board, bucket: ShareBucket<E, R, BodyE>) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	const state = (id: string): Answer<never> =>
		Effect.gen(function* () {
			yield* actorOf
			return shown(Schema.encodeSync(ShareState)(board.shares.state(id)))
		})

	const turnOn = (id: string): Answer<never> =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const made = yield* newHookSecret
			yield* askBoard(() => board.shares.turnOn(id, made.digest, actor))
			// the secret is said once, here: only its digest is kept
			return shown({ ...board.shares.state(id), secret: made.secret })
		})

	const turnOff = (id: string): Answer<never> =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* askBoard(() => board.shares.turnOff(id, actor))
			return shown(board.shares.state(id))
		})

	const notOn = new Answered({ status: 404, message: "This link is not on." })

	/** The record a secret opens, or the same refusal for any secret that opens none. */
	const opened = (secret: string) =>
		Effect.gen(function* () {
			if (!SECRET.test(secret)) {
				return yield* notOn
			}
			const found = board.shares.opens(yield* digestOf(secret))
			return found === undefined ? yield* notOn : found
		})

	/** The text of what a link shows, whole: where its pictures and fonts are named. */
	const textOf = (found: { readonly doc: string; readonly kind: "design" | "whiteboard" }) =>
		found.kind === "design"
			? board.designs
					.html(found.doc)
					.map((page) => page.html)
					.join("\n")
			: JSON.stringify(board.whiteboards.read(found.doc).shapes)

	/** What the address shows, for anyone: nothing of the workspace but the one record. */
	const read = (secret: string): Answer<never> =>
		Effect.gen(function* () {
			const found = yield* opened(secret)
			const title = board.docs.get(found.doc)?.title ?? ""
			if (found.kind === "design") {
				return shown({
					kind: "design",
					title,
					pages: board.designs.html(found.doc).map(({ id, name, html, background }) => ({
						id,
						name,
						html: forVisitor(html, secret),
						...(background === undefined ? {} : { background }),
					})),
				})
			}
			const whole = board.whiteboards.read(found.doc)
			return shown({
				kind: "whiteboard",
				title,
				mark: whole.mark,
				shapes: JSON.parse(forVisitor(JSON.stringify(whole.shapes), secret)),
				...(whole.background === undefined ? {} : { background: whole.background }),
			})
		})

	/** One picture or font the shown record itself names, and no other file of the workspace. */
	const file = (secret: string, id: string): Answer<R> =>
		Effect.gen(function* () {
			const found = yield* opened(secret)
			if (!filesNamedIn(textOf(found)).has(id)) {
				return yield* notOn
			}
			const { file: shownFile, blob } = yield* Effect.mapError(
				Effect.try({
					try: () => board.files.bytesSharedWith(id, found.doc),
					catch: () => notOn,
				}),
				() => notOn,
			)
			const object = yield* Effect.mapError(
				bucket.get(blob),
				() => new Answered({ status: 502, message: "The file's bytes couldn't be read." }),
			)
			if (object === null) {
				return yield* notOn
			}
			return HttpServerResponse.stream(object.body, {
				contentType: shownFile.kind,
				headers: {
					...HEADERS,
					"content-length": String(shownFile.size),
					// a picture or a font, never run as a page
					"x-content-type-options": "nosniff",
					"content-security-policy": "default-src 'none'; sandbox",
				},
			})
		})

	const route = (path: string, method: string): Answer<R> | undefined => {
		const doc = DOC_ROUTE.exec(path)?.[1]
		if (doc !== undefined) {
			return method === "GET"
				? state(doc)
				: method === "PUT"
					? turnOn(doc)
					: method === "DELETE"
						? turnOff(doc)
						: undefined
		}
		if (method !== "GET") {
			return undefined
		}
		const picture = FILE_ROUTE.exec(path)
		if (picture !== null) {
			return file(picture[1] ?? "", picture[2] ?? "")
		}
		return path.startsWith(SHARE_PATH) ? read(path.slice(SHARE_PATH.length)) : undefined
	}

	/** Answers a share route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTag("Answered", (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe(
							{ error: refused.message },
							{ status: refused.status, headers: HEADERS },
						),
					),
				),
				answeringFault("shares: a link failed", "Kira couldn't do that for the link."),
			),
		)
}
