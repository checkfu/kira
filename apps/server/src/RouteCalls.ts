import * as Effect from "effect/Effect"
import { HttpApiSchemaError } from "effect/http-api/HttpApiError"
import { HttpServerError, RouteNotFound } from "effect/http/HttpServerError"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Headers from "effect/http/Headers"
import * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"

/**
 * What a route file hands the workspace: the answer to a call that is one of its own, or None
 * where it is not, so the server's next routes try it.
 */
export type Calls = Effect.Effect<
	Option.Option<HttpServerResponse.HttpServerResponse>,
	never,
	HttpServerRequest
>

/** A path that is not as a route says is not that file's: the server's next routes try it. */
export const notOurs = Effect.flatMap(HttpServerRequest, (request) =>
	Effect.fail(new HttpServerError({ reason: new RouteNotFound({ request }) })),
)

/** The parts of a route's path, read as the schema says; a path that is not as it says is not that file's. */
export const partsOf = <A, I extends Readonly<Record<string, string | undefined>>, RD>(
	schema: Schema.ConstraintCodec<A, I, RD, unknown>,
) => HttpRouter.schemaPathParams(schema).pipe(Effect.catchTag("SchemaError", () => notOurs))

/**
 * A router's calls, as the workspace asks for them: each one in a scope of its own, and a path
 * the router has no route for is None. So is a declared call whose path parts are not as it says:
 * not Code's path, as for the routes that match by hand. What a declared call was sent in its query
 * and could not read is answered 400. Any other fault of the router is a defect.
 */
export const orNotOurs = (
	calls: Effect.Effect<
		HttpServerResponse.HttpServerResponse,
		HttpServerError,
		HttpServerRequest | Scope.Scope
	>,
): Calls =>
	calls.pipe(
		Effect.scoped,
		Effect.asSome,
		Effect.catchTag("HttpServerError", (failed) =>
			failed.reason._tag === "RouteNotFound" ? Effect.succeedNone : Effect.die(failed),
		),
		Effect.catchDefect((defect) =>
			HttpApiSchemaError.is(defect) && defect.kind === "Params"
				? Effect.succeedNone
				: HttpApiSchemaError.is(defect) && defect.kind === "Query"
					? Effect.succeedSome(
							HttpServerResponse.jsonUnsafe(
								{ error: "The question could not be read." },
								{ status: 400 },
							),
						)
					: Effect.die(defect),
		),
	)

/** The app's own address, as the page that calls says where it is; undefined for a call from no page. */
export const ownOrigin = (request: HttpServerRequest): string | undefined => {
	const sent = Headers.get(request.headers, "origin")
	if (Option.isNone(sent)) {
		return undefined
	}
	try {
		const url = new URL(sent.value)
		return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : undefined
	} catch {
		return undefined
	}
}
