import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import {
	frameInOembed,
	mayBeFramed,
	oembedIn,
	PAGE_TITLE_PATH,
	PageAsked,
	playerIn,
	titleIn,
} from "@kira/board/PageTitle"
import type { PageTitled } from "@kira/board/PageTitle"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { bytesAt } from "./FromWeb.ts"
import { answeringFault } from "./Recover.ts"

/** A page of no type said is one; anything else (a picture, a download) is not shown in a frame. */
const PAGE_TYPE = /^(?:$|text\/html\b|application\/xhtml\+xml\b)/iu
const UNREAD: PageTitled = { title: null, frame: null }

/**
 * What a page says of itself, and where it may be shown from: the player it offers, else the page
 * when it lets other sites frame it, else the frame its oEmbed answer holds.
 */
const readPage = (asked: string) =>
	Effect.gen(function* () {
		const { bytes, url, headers } = yield* bytesAt(asked)
		const said = (name: string) => Option.getOrUndefined(Headers.get(headers, name))
		const html = new TextDecoder().decode(bytes)
		const page = url.href
		const own =
			PAGE_TYPE.test(said("content-type")?.trim() ?? "") &&
			mayBeFramed({
				policy: said("content-security-policy"),
				options: said("x-frame-options"),
			})
				? asked
				: undefined
		const oembed = oembedIn(html, page)
		const frame =
			playerIn(html, page) ??
			own ??
			(oembed === undefined
				? undefined
				: yield* Effect.match(bytesAt(oembed), {
						onSuccess: (answer) => frameInOembed(new TextDecoder().decode(answer.bytes), page),
						onFailure: () => undefined,
					}))
		return { title: titleIn(html) ?? null, frame: frame ?? null } satisfies PageTitled
	}).pipe(Effect.catch(() => Effect.succeed(UNREAD)))

/**
 * Reads what a web page calls itself and where it may be framed from, for a link in a doc
 * (@kira/board/PageTitle says why). The page, and the oEmbed answer it names, are read as any
 * address given to the server is: https, the public web only, each redirect checked (FromWeb.ts).
 * Only the title and that address go back, never a page's words or why it could not be read.
 */
export const makePageTitleRoutes = (board: Pick<Board, "bots">) => {
	const title = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		// only a member's page is answered: this is no way to the web for anyone else
		yield* askBoard(() => board.bots.admit(email, null, "screen", at))
		const { url } = yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(PageAsked)),
			() => new Answered({ status: 400, message: "That isn't an address." }),
		)
		return HttpServerResponse.jsonUnsafe(yield* readPage(url))
	})

	return {
		/** Answers the title's route, or None when the path is not it. */
		route: (path: string, method: string) =>
			Option.map(
				Option.fromUndefinedOr(path === PAGE_TITLE_PATH && method === "POST" ? title : undefined),
				(found) =>
					found.pipe(
						Effect.catchTag("Answered", (refused) =>
							Effect.succeed(
								HttpServerResponse.jsonUnsafe(
									{ error: refused.message },
									{ status: refused.status },
								),
							),
						),
						answeringFault("page title: a read failed", "Kira couldn't read that page."),
					),
			),
	}
}
