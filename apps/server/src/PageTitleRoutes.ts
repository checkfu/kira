import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { PAGE_TITLE_PATH, PageAsked, titleIn } from "@kira/board/PageTitle"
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

/**
 * Reads a web page's title for a link in a doc (@kira/board/PageTitle says why). The page is read as
 * any address given to the server is: https, the public web only, each redirect checked
 * (FromWeb.ts). Only its title goes back, never its words or why it could not be read.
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
		const found = yield* Effect.match(bytesAt(url), {
			onSuccess: ({ bytes }) => titleIn(new TextDecoder().decode(bytes)),
			onFailure: () => undefined,
		})
		return HttpServerResponse.jsonUnsafe({ title: found ?? null })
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
