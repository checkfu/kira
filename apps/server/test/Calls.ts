import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import type * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import type { Calls } from "../src/RouteCalls.ts"

/** A route file's calls, built once for a test, which never ends their scope. */
export const builtOf = (made: Effect.Effect<Calls, never, Scope.Scope>) =>
	Effect.runSync(Effect.provideService(made, Scope.Scope, Scope.makeUnsafe()))

/** What a route file's calls answer a request with: None when it is not a call of theirs. */
export const answeredBy = (calls: Calls, request: Request) =>
	Effect.provideService(
		calls,
		HttpServerRequest.HttpServerRequest,
		HttpServerRequest.fromWeb(request),
	)

/**
 * A route file's calls with the server's Worker's feed routes in front of them, as KiraServer puts
 * them: a feed is answered there, and anything else is the route file's.
 */
export const withFeeds = (
	calls: Calls,
	feeds: {
		readonly route: (
			path: string,
			method: string,
		) => Option.Option<
			Effect.Effect<
				HttpServerResponse.HttpServerResponse,
				never,
				HttpServerRequest.HttpServerRequest
			>
		>
	},
): Calls =>
	Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
		const found = feeds.route(new URL(request.url, "http://kira").pathname, request.method)
		return Option.isSome(found) ? Effect.asSome(found.value) : calls
	})
