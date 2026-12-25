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
			(refused.hostStatus === undefined
				? Effect.void
				: Effect.logWarning(`${what}: the agent service failed`, { status: refused.hostStatus })
			).pipe(
				Effect.as(
					HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
				),
			),
		),
		answeringFault(what, words),
	)

const escaped = (text: string): string =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

/** A small page for a person who lands on a route from another site's page: the words, and a way back. */
const pageOf = (words: string, status: number, back: string, backWords: string) =>
	HttpServerResponse.text(
		`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>kira</title>` +
			`<body style="font:16px system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">` +
			`<p>${escaped(words)}</p><p><a href="${escaped(back)}">${escaped(backWords)}</a></p>`,
		{
			status,
			contentType: "text/html; charset=utf-8",
			headers: { "cache-control": "no-store" },
		},
	)

/**
 * As `answeringWith`, for a route a person is sent to by a link: a refusal is a page with the words and a
 * link back to `back`, not JSON. A fault of ours is answered as `answeringWith` does.
 */
export const answeringPageWith =
	(what: string, words: string, back: string, backWords: string) => (answer: Answer) =>
		answer.pipe(
			Effect.catchTag("Answered", (refused) =>
				Effect.succeed(pageOf(refused.message, refused.status, back, backWords)),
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

/**
 * What a person is told when the agent service did not do what was asked of it: `refused` when it
 * said no, else that it was not reached and nothing was `undone` ("saved"). Its status is for the log.
 */
export const serviceFailed =
	({ refused, undone }: { readonly refused: string; readonly undone: string }) =>
	(failed: CheckfuError): Answered =>
		new Answered({
			status: 502,
			message:
				failed.status >= 400 && failed.status < 500
					? refused
					: `The agent service couldn't be reached, so nothing was ${undone}: try again.`,
			hostStatus: failed.status,
		})

/** The agent service's failure to link a chat app. */
export const unlinked = serviceFailed({
	refused: "The agent service wouldn't link it. Check the token, the secret and the IDs you gave.",
	undone: "linked",
})

/** The agent service's failure to take a link to a chat app away. */
export const stillLinked = serviceFailed({
	refused: "The agent service wouldn't take the link away, so it still stands.",
	undone: "changed",
})
