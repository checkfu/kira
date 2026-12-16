import * as Effect from "effect/Effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import type { CheckfuError } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { partsOf } from "./RouteCalls.ts"

// What the route files that answer a person in words have in common: a call of theirs that ends in a
// refusal (`Answered`) is answered in its words, a fault of ours in plain ones, and nothing a person is told
// of a secret is kept by the browser.

/** A route's work: the response, or a refusal in words. */
export type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered,
	HttpServerRequest
>

/** A JSON answer the browser keeps no copy of. */
export const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

/**
 * What a route answers with: a refusal in its words, any other fault plainly. `what` is logged for the
 * operator and `words` is all the browser is told of it.
 */
export const answeringWith = (what: string, words: string) => (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault(what, words),
	)

/** What the part of a route's path must look like: a path that does not is not this file's. */
const OfConnection = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u)),
})

/** A route on a connection's id, answered as `answering` says. */
export const ofConnectionWith =
	(
		answering: (
			answer: Answer,
		) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest>,
	) =>
	(answer: (id: string) => Answer) =>
		partsOf(OfConnection).pipe(Effect.flatMap(({ id }) => answering(answer(id))))

/** What the agent service's failure to link a chat app is told as: its status, in words. */
export const unlinked = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't link it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was linked: try again.`,
	})
