import type { Board } from "@kira/board/Board"
import { LOGO_GATE_PATH } from "@kira/board/Logos"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import { memberCalling } from "./Callers.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs } from "./RouteCalls.ts"

/**
 * Whether the caller may ask for an app's logo: only a member's page does, so this is no way to the
 * web for anyone else. The logo itself is fetched and kept by the worker in front of this server
 * (apps/app/LogoProxy.ts): nothing the web sent is held in the workspace's Durable Object.
 */
export const makeLogoRoutes = (board: Pick<Board, "bots">) => {
	const routes = HttpRouter.add(
		"GET",
		LOGO_GATE_PATH,
		memberCalling(board).pipe(
			Effect.as(HttpServerResponse.empty({ status: 204 })),
			Effect.catchTag("Answered", (refused) =>
				Effect.succeed(
					HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
				),
			),
			answeringFault("logos: the gate failed", "kira couldn't read that logo."),
		),
	)

	/** Answers the logo gate's call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
