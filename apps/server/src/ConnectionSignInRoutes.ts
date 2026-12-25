import type { Board } from "@kira/board/Board"
import { ownPath } from "@kira/board/ConnectionSignIns"
import { webAddress } from "@kira/board/FromWeb"
import { emailOf } from "@kira/board/People"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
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
import { SIGN_IN_RETURN_PATH } from "@kira/board/ScreensDoor"
import type { Actor } from "@kira/board/Values"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { readUpTo } from "./FromWeb.ts"
import type { makeCheckfu } from "./Checkfu.ts"
import { answeringPageWith, answeringWith, ofConnectionWith, shown } from "./RouteAnswers.ts"
import type { Answer } from "./RouteAnswers.ts"
import { notOurs, orNotOurs, ownOrigin } from "./RouteCalls.ts"
import { memberCalling } from "./Callers.ts"
import { stillConnected, tellBots } from "./ConnectionKeyRoutes.ts"
import { listSignedIn } from "./McpTools.ts"
import { leavingWith } from "./ToolCredentials.ts"

/**
 * Where a person signs in to an app with an account, at the app's own page, for a connection of theirs:
 *
 *   POST /api/connections/:id/sign-in { returnTo }   begins: answers the app's page to go to
 *   GET  /api/connections/:id/sign-in                how their newest attempt stands, in words
 *   GET  /api/connections/oauth/callback             where the app's page brings them back to
 *
 * The app's server is asked who may sign people in to it, kira registers itself there (the app must let it),
 * and the person goes to the app's own page. What comes back is a code, once, for the person who pressed:
 * the server trades it (with a proof only it holds) for tokens and gives them straight to the bot's own vault
 * on the agent service, bound to that server's address. No token is sent to a page, kept in a table or written
 * to a log, and nothing the app answered with is repeated: a refusal is in kira's own words. The proof of an
 * attempt is kept with it, in the workspace's table, until the callback takes it (the object may sleep while
 * the person is at the app's page): one that came back after ten minutes says so, and is tried again.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"addOAuthCredential" | "credentials"
>

/** How long a proof is held, and so how long an app's page may take. */
const HELD = 10 * 60 * 1000
/** The most an app's answer to a question of kira's may weigh. */
const ANSWER_MOST = 64 * 1024

const SIGN_IN_PATH = "/api/connections"
export const CALLBACK_PATH = SIGN_IN_RETURN_PATH

/** An address of an app a person connects: https, on a named host of the web, at any port. */
export const publicHttps = (address: string): URL | undefined =>
	webAddress(address, { anyPort: true })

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
		"This app doesn't let kira start an account sign-in for it. Use its key, or ask whoever runs it.",
	denied: "You didn't allow it at the app's page. Nothing was connected.",
	refused: "The app didn't let kira in. Nothing was connected.",
	lost: "The sign-in took too long to come back, so nothing was connected. Try again.",
	unreached: "The agent service couldn't be reached, so nothing was connected: try again.",
	ended: "It was disconnected before the sign-in came back, so nothing was connected.",
	given: "The app didn't give kira a sign-in. Nothing was connected.",
} as const

const back = (to: string) =>
	HttpServerResponse.empty({ status: 302, headers: { location: to, "cache-control": "no-store" } })

const getting = (address: string) =>
	HttpClientRequest.get(address).pipe(HttpClientRequest.setHeader("accept", "application/json"))

/**
 * `web`: asks the app's own servers, which a person named. `checkfu`: undefined where this workspace has
 * no agent service, which is where the tokens would go.
 */
const answering = answeringWith(
	"connections: a sign-in failed",
	"kira couldn't finish that sign-in.",
)
const ofConnection = ofConnectionWith(answering)
// the callback is where a person lands from the app's page: a refusal there is a page they can read
const answeringPage = answeringPageWith(
	"connections: a sign-in failed",
	"kira couldn't finish that sign-in.",
	"/bots/connectors",
	"Connectors",
)

export const makeConnectionSignInRoutes = (
	board: Board,
	checkfu: Checkfu | undefined,
	web: HttpClient.HttpClient,
) => {
	const actorOf = memberCalling(board)

	/**
	 * The connection, the vault its sign-in lands in, and who signed in: a bot's person, into the
	 * bot's vault; a member, into the workspace's vault for a workspace-owned connection.
	 */
	const mineFor = (person: string, id: string) =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			if (connection === undefined) {
				return yield* new Answered({ status: 404, message: "There is no such connection." })
			}
			if (connection.owner === "workspace") {
				const vault = board.settings.workspaceVaultId()
				if (vault === null) {
					return yield* new Answered({
						status: 409,
						message:
							"The workspace has no vault on the agent service yet, so it has nowhere to sign in to.",
					})
				}
				const name = board.people.list().find((each) => each.email === emailOf(person))?.name
				return { connection, vault, bot: null, name: name ?? "A teammate" }
			}
			const bot = board.hosted.get(connection.owner)
			if (bot === undefined || bot.owner !== emailOf(person)) {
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
	/** The same, for a sign-in: the workspace's own connection is an admin's. */
	const toChange = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const found = yield* mineFor(actor.by, id)
			yield* stillConnected(found.connection)
			if (found.bot === null && found.connection.ownAccount !== emailOf(actor.by)) {
				yield* askBoard(() => board.people.needs("admin", actor))
			}
			return found
		})

	/** Asks an app's server for a document, small, as JSON: nothing of it is kept when it is not what was asked. */
	const asked = <A, I>(
		request: HttpClientRequest.HttpClientRequest,
		schema: Schema.Codec<A, I>,
	): Effect.Effect<A | undefined> =>
		web.execute(request).pipe(
			Effect.flatMap((response) =>
				response.status >= 200 && response.status < 300
					? readUpTo(response.stream, ANSWER_MOST)
					: Effect.undefined,
			),
			Effect.timeout("10 seconds"),
			Effect.map((bytes) =>
				bytes === undefined
					? undefined
					: Option.getOrUndefined(
							Schema.decodeOption(Schema.fromJsonString(schema))(new TextDecoder().decode(bytes)),
						),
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
			const found = yield* toChange(actor, id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: "Say where to come back to." }),
			)
			if (!ownPath(body.returnTo)) {
				return yield* new Answered({ status: 400, message: "Say where to come back to." })
			}
			const origin = ownOrigin(request)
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
						client_name: "kira",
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
		const found = yield* Effect.result(toChange(actor, attempt.connection))
		if (board.connections.get(attempt.connection)?.state === "disconnected") {
			return yield* refused(WORDS.ended)
		}
		if (found._tag === "Failure" || checkfu === undefined) {
			return yield* refused(WORDS.unreached)
		}
		const refresh =
			tokens.refresh_token !== undefined && /^[!-~]{8,16384}$/u.test(tokens.refresh_token)
				? Redacted.make(tokens.refresh_token)
				: undefined
		const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
		const { connection, vault } = found.success
		// what signed it in before: this one stands in its place
		const before = yield* checkfu.credentials(vault).pipe(
			Effect.map((held) => leavingWith(held, connection, board.connections.list(connection.owner))),
			Effect.orElseSucceed(() => []),
		)
		const kept = yield* Effect.result(
			checkfu.addOAuthCredential(
				vault,
				{
					connection,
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
		board.hostKeys.letGo(
			before.filter(({ id }) => id !== kept.success).map(({ id }) => ({ vault, credential: id })),
		)
		// disconnected while the service was asked: this one goes too
		board.hostKeys.kept(connection.id)
		yield* listSignedIn(
			board,
			web,
			connection,
			{ header: "authorization", value: Redacted.make(`Bearer ${tokens.access_token}`) },
			actor,
		)
		board.signIns.answered(state, "connected", null, at)
		// the agents that hold it are told at the next look: it may now be used
		tellBots(board, connection, at)
		return back(attempt.returnTo)
	})

	const routes = Layer.mergeAll(
		// reading it uses it up: a HEAD (a link checker's look) is none of ours, as it was before the router
		HttpRouter.add(
			"GET",
			CALLBACK_PATH,
			Effect.flatMap(HttpServerRequest, (request) =>
				request.method === "HEAD" ? notOurs : answeringPage(callback),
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
