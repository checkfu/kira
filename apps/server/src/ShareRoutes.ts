import type { Board } from "@kira/board/Board"
import { ShareState } from "@kira/board/DocShares"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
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

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const HEADERS = {
	"cache-control": "no-store",
	"x-robots-tag": "noindex, nofollow",
	"referrer-policy": "no-referrer",
} as const

const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: HEADERS })

export const makeShareRoutes = (board: Board) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	const state = (id: string): Answer =>
		Effect.gen(function* () {
			yield* actorOf
			return shown(Schema.encodeSync(ShareState)(board.shares.state(id)))
		})

	const turnOn = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const made = yield* newHookSecret
			yield* askBoard(() => board.shares.turnOn(id, made.digest, actor))
			// the secret is said once, here: only its digest is kept
			return shown({ ...board.shares.state(id), secret: made.secret })
		})

	const turnOff = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* askBoard(() => board.shares.turnOff(id, actor))
			return shown(board.shares.state(id))
		})

	/** What the address shows, for anyone: nothing of the workspace but the one record. */
	const read = (secret: string): Answer =>
		Effect.gen(function* () {
			if (!SECRET.test(secret)) {
				return yield* new Answered({ status: 404, message: "This link is not on." })
			}
			const opened = board.shares.opens(yield* digestOf(secret))
			if (opened === undefined) {
				return yield* new Answered({ status: 404, message: "This link is not on." })
			}
			const doc = board.docs.get(opened.doc)
			const title = doc?.title ?? ""
			return opened.kind === "design"
				? shown({
						kind: "design",
						title,
						pages: board.designs.html(opened.doc).map(({ id, name, html, background }) => ({
							id,
							name,
							html,
							...(background === undefined ? {} : { background }),
						})),
					})
				: shown({ kind: "whiteboard", title, ...board.whiteboards.read(opened.doc) })
		})

	const route = (path: string, method: string): Answer | undefined => {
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
		return path.startsWith(SHARE_PATH) && method === "GET"
			? read(path.slice(SHARE_PATH.length))
			: undefined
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
