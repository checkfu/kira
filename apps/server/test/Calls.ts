import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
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
