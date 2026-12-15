import type { Board } from "@kira/board/Board"
import { ownPath } from "@kira/board/ConnectionSignIns"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import type * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ConnectionSignInApi } from "@kira/wire/ConnectionSignInApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { notOurs, orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * Where a person signs in to an app with an account, at the app's own page, for a connection of theirs:
 *
 *   POST /api/connections/:id/sign-in { returnTo }   begins: answers the app's page to go to
 *   GET  /api/connections/:id/sign-in                how their newest attempt stands, in words
 *   GET  /api/connections/oauth/callback             where the app's page brings them back to
 *
 * The app's server is asked who may sign people in to it, Kira registers itself there (the app must let it),
 * and the person goes to the app's own page. What comes back is a code, once, for the person who pressed:
 * the server trades it (with a proof only it holds) for tokens and gives them straight to the bot's own vault
 * on the agent service, bound to that server's address. No token is sent to a page, kept in a table or written
 * to a log, and nothing the app answered with is repeated: a refusal is in Kira's own words. The proof of an
 * attempt is kept with it, in the workspace's table, until the callback takes it (the object may sleep while
 * the person is at the app's page): one that came back after ten minutes says so, and is tried again.
 */

type Checkfu = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "addOAuthCredential">

/** How long a proof is held, and so how long an app's page may take. */
const HELD = 10 * 60 * 1000
/** The most an app's answer to a question of Kira's may weigh. */
const ANSWER_MOST = 64 * 1024

export const SIGN_IN_PATH = "/api/connections"
export const CALLBACK_PATH = "/api/connections/oauth/callback"

/** Whether an address is https on a host the internet reaches: never a machine's own or a private one. */
export const publicHttps = (address: string): URL | undefined => {
	try {
		const url = new URL(address)
		const host = url.hostname.toLowerCase()
		const own =
			host === "localhost" ||
			host.endsWith(".localhost") ||
			host.endsWith(".local") ||
			host.endsWith(".internal") ||
			host.includes(":") ||
			/^(0|10|127)\./u.test(host) ||
			/^192\.168\./u.test(host) ||
			/^169\.254\./u.test(host) ||
			/^172\.(1[6-9]|2\d|3[01])\./u.test(host)
		return url.protocol === "https:" && url.username === "" && url.password === "" && !own
			? url
			: undefined
	} catch {
		return undefined
	}
}

const base64url = (bytes: Uint8Array): string =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "")

const randomText = (size: number): string => base64url(crypto.getRandomValues(new Uint8Array(size)))

const challengeOf = (verifier: string) =>
	Effect.promise(async () =>
		base64url(
			new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
		),
	)

const Resource = Schema.Struct({ authorization_servers: Schema.Array(Schema.String) })
const Server = Schema.Struct({
	authorization_endpoint: Schema.String,
	token_endpoint: Schema.String,
	registration_endpoint: Schema.optional(Schema.String),
})
const Registered = Schema.Struct({ client_id: Schema.String })
const Tokens = Schema.Struct({
	access_token: Schema.String,
	refresh_token: Schema.optional(Schema.String),
	expires_in: Schema.optional(Schema.Finite),
	scope: Schema.optional(Schema.String),
})
const Given = Schema.Struct({ returnTo: Schema.String })

const WORDS = {
	noSignIn:
		"This app doesn't let Kira start an account sign-in for it. Use its key, or ask whoever runs it.",
	denied: "You didn't allow it at the app's page. Nothing was connected.",
	refused: "The app didn't let Kira in. Nothing was connected.",
	lost: "The sign-in took too long to come back, so nothing was connected. Try again.",
	unreached: "The agent service couldn't be reached, so nothing was connected: try again.",
	given: "The app didn't give Kira a sign-in. Nothing was connected.",
} as const

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const shown = (body: unknown) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "no-store" } })

const back = (to: string) =>
	HttpServerResponse.empty({ status: 302, headers: { location: to, "cache-control": "no-store" } })

const getting = (address: string) =>
	HttpClientRequest.get(address).pipe(HttpClientRequest.setHeader("accept", "application/json"))

const originOf = (request: HttpServerRequest): string | undefined => {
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

/**
 * `web`: asks the app's own servers, which a person named. `checkfu`: undefined where this workspace has
 * no agent service, which is where the tokens would go.
 */
/** What the part of a route's path must look like: a path that does not is not this file's. */
const OfConnection = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u)),
})

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("connections: a sign-in failed", "Kira couldn't finish that sign-in."),
	)
const ofConnection = (answer: (id: string) => Answer) =>
	partsOf(OfConnection).pipe(Effect.flatMap(({ id }) => answering(answer(id))))

export const makeConnectionSignInRoutes = (
	board: Board,
	checkfu: Checkfu | undefined,
	web: HttpClient.HttpClient,
) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	/** The connection, its bot's vault, and the person: only the person whose bot it is. */
	const mineFor = (person: string, id: string) =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			const bot = connection === undefined ? undefined : board.hosted.get(connection.owner)
			if (connection === undefined || bot === undefined || bot.owner !== emailOf(person)) {
				return yield* new Answered({ status: 404, message: "There is no such connection." })
			}
			const on = board.hosted.onHost(bot.id)
			if (on === null) {
				return yield* new Answered({
					status: 409,
					message: `${bot.name} isn't on the agent service yet, so it has no vault to sign in to.`,
				})
			}
			return { connection, vault: on.vault, bot: bot.id, name: bot.name }
		})

	/** Asks an app's server for a document, small, as JSON: nothing of it is kept when it is not what was asked. */
	const asked = <A, I>(
		request: HttpClientRequest.HttpClientRequest,
		schema: Schema.Codec<A, I>,
	): Effect.Effect<A | undefined> =>
		web.execute(request).pipe(
			Effect.flatMap((response) =>
				response.status >= 200 && response.status < 300 ? response.text : Effect.undefined,
			),
			Effect.timeout("10 seconds"),
			Effect.map((text) =>
				text === undefined || text.length > ANSWER_MOST
					? undefined
					: Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(schema))(text)),
			),
			Effect.orElseSucceed(() => undefined),
		)

	/** The server that signs people in to an app's server, and what it takes: found as the app says. */
	const discover = (server: URL) =>
		Effect.gen(function* () {
			const origin = server.origin
			const named = yield* asked(
				getting(
					`${origin}/.well-known/oauth-protected-resource${server.pathname === "/" ? "" : server.pathname}`,
				),
				Resource,
			)
			const root = yield* named === undefined
				? asked(getting(`${origin}/.well-known/oauth-protected-resource`), Resource)
				: Effect.succeed(named)
			const issuer = publicHttps(root?.authorization_servers[0] ?? origin)
			if (issuer === undefined) {
				return undefined
			}
			const meta = yield* asked(
				getting(
					`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname === "/" ? "" : issuer.pathname}`,
				),
				Server,
			)
			return meta !== undefined &&
				publicHttps(meta.authorization_endpoint) !== undefined &&
				publicHttps(meta.token_endpoint) !== undefined &&
				meta.registration_endpoint !== undefined &&
				publicHttps(meta.registration_endpoint) !== undefined
				? { ...meta, registration_endpoint: meta.registration_endpoint }
				: undefined
		})

	const begin = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const found = yield* mineFor(actor.by, id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: "Say where to come back to." }),
			)
			if (!ownPath(body.returnTo)) {
				return yield* new Answered({ status: 400, message: "Say where to come back to." })
			}
			const origin = originOf(request)
			if (origin === undefined) {
				return yield* new Answered({
					status: 409,
					message:
						"A sign-in needs this workspace's own address to come back to: open it by its address.",
				})
			}
			const server = publicHttps(found.connection.server)
			const found2 = server === undefined ? undefined : yield* discover(server)
			if (server === undefined || found2 === undefined) {
				return yield* new Answered({ status: 409, message: WORDS.noSignIn })
			}
			const redirect = `${origin}${CALLBACK_PATH}`
			const registered = yield* asked(
				HttpClientRequest.post(found2.registration_endpoint).pipe(
					HttpClientRequest.setHeader("accept", "application/json"),
					HttpClientRequest.bodyJsonUnsafe({
						client_name: "Kira",
						redirect_uris: [redirect],
						grant_types: ["authorization_code", "refresh_token"],
						response_types: ["code"],
						token_endpoint_auth_method: "none",
					}),
				),
				Registered,
			)
			if (registered === undefined) {
				return yield* new Answered({ status: 409, message: WORDS.noSignIn })
			}
			const at = yield* Clock.currentTimeMillis
			const attempt = `signin_${randomText(16)}`
			const verifier = randomText(48)
			const challenge = yield* challengeOf(verifier)
			yield* askBoard(() =>
				board.signIns.start(
					{
						id: attempt,
						connection: id,
						person: actor.by,
						returnTo: body.returnTo,
						clientId: registered.client_id,
						tokenEndpoint: found2.token_endpoint,
						resource: found.connection.server,
						scope: null,
						verifier,
						redirect,
					},
					at,
				),
			)
			const to = new URL(found2.authorization_endpoint)
			to.searchParams.set("response_type", "code")
			to.searchParams.set("client_id", registered.client_id)
			to.searchParams.set("redirect_uri", redirect)
			to.searchParams.set("state", attempt)
			to.searchParams.set("code_challenge", challenge)
			to.searchParams.set("code_challenge_method", "S256")
			to.searchParams.set("resource", found.connection.server)
			return shown({ url: to.toString() })
		})

	const standingRead = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* mineFor(actor.by, id)
			const at = yield* Clock.currentTimeMillis
			return board.signIns.said(id, actor.by, at)
		})

	const signInGroup = HttpApiBuilder.group(ConnectionSignInApi, "signIn", (handlers) =>
		handlers.handle("standing", ({ params }) =>
			Effect.andThen(
				unkeptAnswer,
				declared(standingRead(params.id), "connections: a sign-in failed"),
			),
		),
	)

	/** The app's page brings the person back: with a code, or with its refusal. */
	const callback: Answer = Effect.gen(function* () {
		const actor = yield* actorOf
		const request = yield* HttpServerRequest
		const url = new URL(request.url, "http://kira.local")
		const state = url.searchParams.get("state") ?? ""
		const attempt = board.signIns.get(state)
		if (
			attempt === undefined ||
			attempt.person !== emailOf(actor.by) ||
			attempt.state !== "waiting"
		) {
			return yield* new Answered({
				status: 400,
				message: "That sign-in isn't waiting any more. Start it again from the app's card.",
			})
		}
		const at = yield* Clock.currentTimeMillis
		// the one callback that takes the proof is the one that finishes: a second, while it is at it, is told so
		const proof = board.signIns.take(state)
		if (proof === undefined && at - attempt.startedAt <= HELD) {
			return yield* new Answered({
				status: 400,
				message: "That sign-in is being finished. Wait a moment, then look at the app's card.",
			})
		}
		const refused = (why: string) =>
			Effect.sync(() => {
				board.signIns.answered(state, "refused", why, at)
				return back(attempt.returnTo)
			})
		if (url.searchParams.has("error")) {
			return yield* refused(
				url.searchParams.get("error") === "access_denied" ? WORDS.denied : WORDS.refused,
			)
		}
		const code = url.searchParams.get("code")
		if (code === null || code === "" || at - attempt.startedAt > HELD) {
			return yield* refused(WORDS.lost)
		}
		if (proof === undefined) {
			return yield* refused(WORDS.lost)
		}
		const tokens = yield* asked(
			HttpClientRequest.post(attempt.tokenEndpoint).pipe(
				HttpClientRequest.setHeader("accept", "application/json"),
				HttpClientRequest.bodyUrlParams({
					grant_type: "authorization_code",
					code,
					redirect_uri: proof.redirect,
					client_id: attempt.clientId,
					code_verifier: proof.verifier,
					...(attempt.resource === null ? {} : { resource: attempt.resource }),
				}),
			),
			Tokens,
		)
		if (tokens === undefined || !/^[!-~]{8,16384}$/u.test(tokens.access_token)) {
			return yield* refused(WORDS.given)
		}
		const found = yield* Effect.result(mineFor(actor.by, attempt.connection))
		if (found._tag === "Failure" || checkfu === undefined) {
			return yield* refused(WORDS.unreached)
		}
		const refresh =
			tokens.refresh_token !== undefined && /^[!-~]{8,16384}$/u.test(tokens.refresh_token)
				? Redacted.make(tokens.refresh_token)
				: undefined
		const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
		const kept = yield* Effect.result(
			checkfu.addOAuthCredential(
				found.success.vault,
				{
					server: found.success.connection.server,
					by: name ?? "A teammate",
					attempt: `kira-oauth-${state}`,
					clientId: attempt.clientId,
					tokenEndpoint: attempt.tokenEndpoint,
					scope: tokens.scope ?? null,
					resource: attempt.resource,
					expiresAt:
						tokens.expires_in === undefined
							? null
							: DateTime.formatIso(DateTime.makeUnsafe(at + tokens.expires_in * 1000)),
				},
				{ access: Redacted.make(tokens.access_token), refresh },
			),
		)
		if (kept._tag === "Failure") {
			return yield* refused(WORDS.unreached)
		}
		board.signIns.answered(state, "connected", null, at)
		// the bot's agent is told at the next look: its connection may now be used
		board.hosted.nudge(found.success.bot, at)
		return back(attempt.returnTo)
	})

	const routes = Layer.mergeAll(
		// reading it uses it up: a HEAD (a link checker's look) is none of ours, as it was before the router
		HttpRouter.add(
			"GET",
			CALLBACK_PATH,
			Effect.flatMap(HttpServerRequest, (request) =>
				request.method === "HEAD" ? notOurs : answering(callback),
			),
		),
		HttpRouter.add("POST", `${SIGN_IN_PATH}/:id/sign-in`, ofConnection(begin)),
		HttpApiBuilder.layer(ConnectionSignInApi).pipe(
			Layer.provide(signInGroup),
			Layer.provide(HttpServer.layerServices),
		),
	)

	/** Answers a sign-in route, or None when the path is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
