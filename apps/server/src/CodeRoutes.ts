import type { Board } from "@kira/board/Board"
import { CodeHarness } from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { isRefused } from "@kira/board/Refused"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Refused, sseOf } from "./Checkfu.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"

/**
 * What Code asks of a run on Checkfu, which is not the board's to answer:
 *
 *   GET  /api/code/models?harness=pi       the models that harness can run → { models }
 *   GET  /api/code/sessions/:id/feed       the session's feed (server-sent events), after ?after=
 *   POST /api/code/sessions/:id/messages   { text }
 *   POST /api/code/sessions/:id/interrupt
 *
 * A session is its owner's alone: anyone else's is not found. Starting a
 * session and starting it again are commands on the board (see CodeRuns).
 */

type Checkfu = Effect.Success<typeof makeCheckfu>

const MessageRequest = Schema.Struct({
	text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16_000)),
})
const decodeHarness = Schema.decodeUnknownOption(CodeHarness)
const SESSION_ROUTE = /^\/api\/code\/sessions\/(code_[0-9a-f]{32})\/(feed|messages|interrupt)$/u

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Refused | CheckfuError,
	HttpServerRequest
>

/** Its run, once one is attached: messages and stops wait for it. */
const runOf = (session: CodeSession) =>
	session.checkfu === null
		? Effect.fail(new Refused({ status: 409, message: "The session is still starting" }))
		: Effect.succeed(session.checkfu)

export const makeCodeRoutes = (board: Board, checkfu: Checkfu) => {
	/** The member calling: the gate named them, and the board knows them. */
	const caller = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
		const at = yield* Clock.currentTimeMillis
		return yield* Effect.try({
			try: () => {
				if (email === undefined) {
					throw new Refused({ status: 401, message: "Signed out" })
				}
				return board.agents.admit(email, null, "screen", at)
			},
			catch: (error) =>
				isRefused(error)
					? new Refused({ status: 403, message: error.message })
					: new Refused({ status: 401, message: "Signed out" }),
		})
	})
	/** The caller's own session. */
	const sessionOf = (id: string) =>
		Effect.flatMap(caller, (actor) => {
			const session = board.code.get(id)
			return session === undefined || session.owner !== actor.for
				? Effect.fail(new Refused({ status: 404, message: "No such session" }))
				: Effect.succeed(session)
		})

	const models: Answer = Effect.gen(function* () {
		yield* caller
		const request = yield* HttpServerRequest
		const asked = new URL(request.url, "http://kira").searchParams.get("harness")
		const harness = yield* Effect.mapError(
			Effect.fromOption(decodeHarness(asked)),
			() => new Refused({ status: 400, message: "Name a harness: pi, claude-code or codex" }),
		)
		return HttpServerResponse.jsonUnsafe({ models: yield* checkfu.models(harness) })
	})
	const feed = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			if (session.checkfu === null) {
				// Nothing to follow yet: the screen asks again shortly.
				return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
			}
			const request = yield* HttpServerRequest
			const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
			return HttpServerResponse.stream(
				checkfu.follow(session.checkfu, Number.isSafeInteger(after) ? after : 0).pipe(
					Stream.map(sseOf),
					Stream.encodeText,
					// A stream that breaks ends the response; the screen reconnects after the last event.
					Stream.catchCause(() => Stream.empty),
				),
				{
					contentType: "text/event-stream",
					headers: { "cache-control": "no-cache, no-transform" },
				},
			)
		})
	const message = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(MessageRequest)),
				() => new Refused({ status: 400, message: "Send some text" }),
			)
			yield* checkfu.message(run, body.text)
			return HttpServerResponse.empty({ status: 204 })
		})
	const interrupt = (id: string): Answer =>
		Effect.gen(function* () {
			yield* checkfu.interrupt(yield* Effect.flatMap(sessionOf(id), runOf))
			return HttpServerResponse.empty({ status: 204 })
		})

	const route = (path: string, method: string): Answer | undefined => {
		if (path === "/api/code/models" && method === "GET") {
			return models
		}
		const [, id = "", action] = SESSION_ROUTE.exec(path) ?? []
		if (action === "feed" && method === "GET") {
			return feed(id)
		}
		if (action === "messages" && method === "POST") {
			return message(id)
		}
		if (action === "interrupt" && method === "POST") {
			return interrupt(id)
		}
		return undefined
	}

	/** Answers a Code route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTags({
					Refused: (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					CheckfuError: (failed) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe(
								{ error: `The agent host answered ${failed.status}: ${failed.message}` },
								{ status: 502 },
							),
						),
				}),
				Effect.catchCause((cause) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe(
							{ error: "Code couldn't do that.", detail: String(cause).slice(0, 300) },
							{ status: 500 },
						),
					),
				),
			),
		)
}
