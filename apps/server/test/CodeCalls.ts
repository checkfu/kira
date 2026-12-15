import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Scope from "effect/Scope"
import type { makeCodeRoutes } from "../src/CodeRoutes.ts"

/** Code's routes, built once for a test, which never ends their scope. */
export const builtOf = (made: ReturnType<typeof makeCodeRoutes>) =>
	Effect.runSync(Effect.provideService(made, Scope.Scope, Scope.makeUnsafe()))

/** What Code's routes answer a request with: None when it is not a call of theirs. */
export const answeredBy = (calls: ReturnType<typeof builtOf>, request: Request) =>
	Effect.provideService(
		calls,
		HttpServerRequest.HttpServerRequest,
		HttpServerRequest.fromWeb(request),
	)
