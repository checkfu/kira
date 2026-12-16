import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import { NewSecret, SentSecret } from "@kira/board/SecretRefs"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import type * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ConnectionApi } from "@kira/wire/ConnectionApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import { credentialCovers } from "./ToolCredentials.ts"

/**
 * Where a person gives a connection a key, the one time Kira sees it. A connection is an outside
 * server given to one of their bots; its key goes straight to the agent service, into that bot's
 * own vault, bound to that server's address alone:
 *
 *   GET    /api/connections/:id/key              whether one is set, for which address, by whom, when
 *   POST   /api/connections/:id/key { value, header? }   sets it, or replaces its value
 *   DELETE /api/connections/:id/key              takes it away
 *
 * The address is the connection's, read here: nothing a form sends can name another. The value is
 * kept nowhere here: no row, answer or log line holds it, nor what the service said of a request
 * that carried it (a refusal there can repeat what it was sent).
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"credentials" | "addKey" | "removeKey" | "replaceSecret"
>

export const KEY_PATH = "/api/connections"

const Given = Schema.Struct({
	value: SentSecret,
	/** how it is sent: Authorization as a bearer by default, or a header of its own, the value alone */
	header: Schema.optional(NewSecret.fields.header),
})

const UNREAD =
	"That can't be a key. Its value is 8 characters or more with no spaces, and a header is a name such as X-Api-Key."

/** The agent service's own reason, kept short: said beside what Kira could not do for it. */
const reasonOf = (failed: CheckfuError): string => {
	const said = failed.message.trim().replaceAll(/\s+/gu, " ").slice(0, 200)
	return said === "" ? "" : ` It said: ${said}`
}

export const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service refused it (${failed.status}).${reasonOf(failed)}`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

/** What the part of a route's path must look like: one that does not is not this file's. */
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
		answeringFault("connections: keeping a key failed", "Kira couldn't keep that key."),
	)
const ofConnection = (answer: (id: string) => Answer) =>
	partsOf(OfConnection).pipe(Effect.flatMap(({ id }) => answering(answer(id))))

const shown = (key: unknown) =>
	HttpServerResponse.jsonUnsafe(key, { headers: { "cache-control": "no-store" } })

/** `checkfu`: undefined where this workspace has no agent service, which is where a key would go. */
export const makeConnectionKeyRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "Keys are kept on the agent service, and this workspace has none set up.",
					}),
				)
			: Effect.succeed(checkfu)

	/** The member calling, on a screen: no bot comes this way. */
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	/**
	 * The connection, its bot's vault on the host, and the person: only the person whose bot it is
	 * (as for the bot's other settings), and only for a bot that lives on the agent service.
	 */
	const mineFor = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			const bot = connection === undefined ? undefined : board.hosted.get(connection.owner)
			if (connection === undefined || bot === undefined || bot.owner !== emailOf(actor.by)) {
				return yield* new Answered({ status: 404, message: "There is no such connection." })
			}
			const on = board.hosted.onHost(bot.id)
			if (on === null) {
				return yield* new Answered({
					status: 409,
					message: `${bot.name} isn't on the agent service yet, so it has no vault to keep a key in.`,
				})
			}
			const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
			return { connection, vault: on.vault, by: name ?? "A teammate", bot: bot.id }
		})

	const mine = (id: string) => Effect.flatMap(actorOf, (actor) => mineFor(actor, id))

	/** The keys the bot's vault holds for the connection's address, and what the page says of them. */
	const state = (vault: string, server: string) =>
		Effect.gen(function* () {
			const service = yield* host
			const held = (yield* Effect.mapError(service.credentials(vault), unkept)).filter((each) =>
				credentialCovers(each.auth, server),
			)
			const [first] = held
			return {
				held,
				shown: {
					address: server,
					set: first !== undefined,
					by: first?.metadata?.["kira_set_by"] ?? null,
					at: first?.created_at ?? null,
				},
			}
		})

	const readState = (id: string) =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			return (yield* state(found.vault, found.connection.server)).shown
		})

	const keyGroup = HttpApiBuilder.group(ConnectionApi, "key", (handlers) =>
		handlers.handle("state", ({ params }) =>
			Effect.andThen(
				unkeptAnswer,
				declared(readState(params.id), "connections: keeping a key failed"),
			),
		),
	)

	/**
	 * Sets a connection's key, or a new value for the one it has: in its bot's own vault, bound to
	 * the connection's address (read here, never given). `found` is `mineFor`'s answer.
	 */
	const keep = (
		found: Effect.Success<ReturnType<typeof mineFor>>,
		value: Redacted.Redacted,
		header: string,
		before: string,
	) =>
		Effect.gen(function* () {
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection.server)
			const [only] = held
			if (held.length > 1 || (only !== undefined && only.auth.type !== "static_secret")) {
				return yield* new Answered({
					status: 409,
					message:
						"The agent service holds a sign-in, or more than one key, for this server: remove it first.",
				})
			}
			if (only === undefined) {
				yield* Effect.mapError(
					service.addKey(
						found.vault,
						{ server: found.connection.server, header, before, by: found.by },
						value,
					),
					unkept,
				)
			} else {
				const replaced = yield* Effect.mapError(
					service.replaceSecret({ vault: found.vault, credential: only.id }, value),
					unkept,
				)
				// a service that no longer knows it is given it anew
				if (!replaced) {
					yield* Effect.mapError(
						service.addKey(
							found.vault,
							{ server: found.connection.server, header, before, by: found.by },
							value,
						),
						unkept,
					)
				}
			}
			// the bot's agent is told at the next look: its connection may now be used, or no longer
			board.hosted.nudge(found.bot, yield* Clock.currentTimeMillis)
			return (yield* state(found.vault, found.connection.server)).shown
		})

	const give = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const header = body.header ?? "Authorization"
			return shown(
				yield* keep(found, body.value, header, header === "Authorization" ? "Bearer " : ""),
			)
		})

	const remove = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection.server)
			yield* Effect.forEach(
				held.filter((each) => each.auth.type === "static_secret"),
				(each) => Effect.mapError(service.removeKey(found.vault, each.id), unkept),
				{ discard: true },
			)
			// the bot's agent is told at the next look: its connection may now be used, or no longer
			board.hosted.nudge(found.bot, yield* Clock.currentTimeMillis)
			return shown((yield* state(found.vault, found.connection.server)).shown)
		})

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(ConnectionApi).pipe(
			Layer.provide(keyGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("POST", `${KEY_PATH}/:id/key`, ofConnection(give)),
		HttpRouter.add("DELETE", `${KEY_PATH}/:id/key`, ofConnection(remove)),
	)
	return {
		/** Answers a connection key's call, or None when it is not one. */
		calls: Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs),
		/**
		 * Gives a connection the key a person gave a card for (a bot's ask): the connection as it is
		 * now, its bot's vault, its address; the header and its prefix are the ask's. The caller has
		 * checked the ask is still good.
		 */
		keepFor: (
			actor: Actor,
			connection: string,
			value: Redacted.Redacted,
			header: string,
			before: string,
		) => Effect.flatMap(mineFor(actor, connection), (found) => keep(found, value, header, before)),
	}
}
