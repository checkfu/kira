import { Effect } from "effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import type { Cause } from "effect"

// Going on after something failed is often right: one clock failing must not stop the others,
// one session the host won't answer for must not stop the rest. Going on silently never is:
// a failure nobody recorded is one nobody can find. So every "recover and carry on" in the
// server is this one thing: it logs what failed and why, then answers with the fallback.
//
// `what` is the same words every time, so the same failure can be counted. Which session, bot or
// run it was goes beside it as a field (`Effect.annotateLogs({ session })`), never into the words.

/**
 * Carries on after `work` fails or dies: logs it under `what` (with the cause), then answers
 * `fallback`. For work whose failure must not stop what runs beside it.
 */
export const recovering =
	<B>(what: string, fallback: B, level: "Warn" | "Error" = "Error") =>
	<A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A | B, never, R> =>
		work.pipe(
			Effect.catchCause((cause: Cause.Cause<E>) =>
				Effect.as(
					level === "Warn" ? Effect.logWarning(what, cause) : Effect.logError(what, cause),
					fallback,
				),
			),
		)

/**
 * For a route's last resort: a fault of ours answers 500 with `words` and nothing else. What
 * went wrong is logged under `what`, with the call it was, where the operator reads. It is never sent to the browser:
 * a cause can carry a query, a path or a stored value.
 */
export const answeringFault =
	(what: string, words: string, call: { readonly method?: string; readonly path?: string } = {}) =>
	<A, E, R>(work: Effect.Effect<A, E, R>) =>
		work.pipe(
			recovering(what, HttpServerResponse.jsonUnsafe({ error: words }, { status: 500 })),
			Effect.annotateLogs(call),
		)
