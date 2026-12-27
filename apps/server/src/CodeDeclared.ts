import { Cause, Effect } from "effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpEffect from "effect/http/HttpEffect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import {
	CodeBadInput,
	CodeConflict,
	CodeFault,
	CodeHostFailed,
	CodeHostOlder,
	CodeNotAllowed,
	CodeNotFound,
	CodeSignedOut,
} from "@kira/wire/CodeApi"
import type { Answered } from "./Answered.ts"
import { passedOn } from "./Checkfu.ts"
import type { CheckfuError } from "./Checkfu.ts"

/** Machine and hosted reads use the same error bodies for each status. */
export const codeRefusal = ({ status, message }: Answered) => {
	const said = { error: message }
	switch (status) {
		case 401:
			return new CodeSignedOut(said)
		case 403:
			return new CodeNotAllowed(said)
		case 404:
			return new CodeNotFound(said)
		case 400:
			return new CodeBadInput(said)
		case 409:
			return new CodeConflict(said)
		case 501:
			return new CodeHostOlder(said)
		case 502:
			return new CodeHostFailed(said)
		default:
			return undefined
	}
}

/**
 * What a route declared in `CodeApi` does with the ways its work fails: each refusal is the one the
 * contract names for its status, the host's fault is the host's, and any other fault is logged with
 * the call it was and told as nothing more than that.
 */
export const declared = <A, R>(
	work: Effect.Effect<A, Answered | CheckfuError, R>,
	what = "code: a request failed",
) =>
	Effect.flatMap(HttpServerRequest, (request) =>
		work.pipe(
			Effect.catchTags({
				Answered: (refused) => {
					const error = codeRefusal(refused)
					return error === undefined ? Effect.die(refused) : Effect.fail(error)
				},
				CheckfuError: (failed) => {
					const { status, body } = passedOn(failed)
					return status === 501
						? Effect.fail(new CodeHostOlder(body))
						: Effect.fail(new CodeHostFailed(body))
				},
			}),
			Effect.catchDefect((defect) =>
				Effect.logError(what, Cause.die(defect)).pipe(
					Effect.annotateLogs({
						method: request.method,
						path: new URL(request.url, "http://localhost").pathname,
					}),
					Effect.andThen(Effect.fail(new CodeFault({ error: "Code couldn't do that." }))),
				),
			),
		),
	)

/** An answer that carries this cache rule, whatever it is. */
export const cachedAs = (rule: string) =>
	HttpEffect.appendPreResponseHandler((_request, response) =>
		Effect.succeed(HttpServerResponse.setHeader(response, "cache-control", rule)),
	)

/** An answer read from the host for one page: kept by no cache. */
export const unkeptAnswer = cachedAs("private, no-store")
